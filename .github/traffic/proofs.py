"""Publish immutable clone snapshots and independently check their OTS receipts."""
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen

from bitcoin.core import CBlockHeader, b2lx
from opentimestamps.core.notary import BitcoinBlockHeaderAttestation, PendingAttestation
from opentimestamps.core.serialize import StreamDeserializationContext
from opentimestamps.core.timestamp import DetachedTimestampFile

EXPLORERS = ("https://blockstream.info/api", "https://mempool.space/api")

def chain_get(url):
    with urlopen(Request(url, headers={"User-Agent": "HKUDS-traffic-proof/1"}), timeout=12) as response:
        return response.read(1024).decode().strip()

def read_receipt(snapshot, proof):
    with proof.open("rb") as stream:
        ctx = StreamDeserializationContext(stream)
        receipt = DetachedTimestampFile.deserialize(ctx)
        ctx.assert_eof()
    digest = hashlib.sha256(snapshot.read_bytes()).digest()
    if receipt.timestamp.msg != digest or receipt.file_hash_op.TAG_NAME != "sha256":
        raise ValueError("Receipt does not match SHA-256 of the snapshot")
    attestations = list(receipt.timestamp.all_attestations())
    if not any(isinstance(a, (PendingAttestation, BitcoinBlockHeaderAttestation)) for _, a in attestations):
        raise ValueError("Receipt has no calendar or Bitcoin attestation")
    return attestations

def verify_receipt(snapshot, proof):
    for message, att in read_receipt(snapshot, proof):
        if not isinstance(att, BitcoinBlockHeaderAttestation):
            continue
        hashes = [chain_get(base+"/block-height/"+str(att.height)) for base in EXPLORERS]
        if hashes[0] != hashes[1] or not re.fullmatch("[a-f0-9]{64}", hashes[0]):
            raise ValueError("Independent Bitcoin sources disagree")
        raw = bytes.fromhex(chain_get(EXPLORERS[0]+"/block/"+hashes[0]+"/header"))
        header = CBlockHeader.deserialize(raw)
        if len(raw) != 80 or b2lx(header.GetHash()) != hashes[0]:
            raise ValueError("Invalid Bitcoin block header")
        stamp = att.verify_against_blockheader(message, header)
        return dict(status="confirmed", height=att.height, block=hashes[0],
                    blockTime=datetime.fromtimestamp(stamp,timezone.utc).isoformat())
    return {"status":"pending"}

def audit(data):
    if data["schema"] != 1 or data["metric"] != "github.repository.clones" or data["org"] != "HKUDS":
        raise ValueError("Invalid data source")
    for project in data["projects"]:
        series = project["series"]
        if len(series) != len(data["dates"]):
            raise ValueError("Invalid daily series")
        counts = [v for v in series if v is not None]
        if any(type(v) is not int or v < 0 for v in counts):
            raise ValueError("Invalid clone count")
        expected = sum(counts) if counts else (0 if project["window"] == 0 else None)
        if project["total"] != expected:
            raise ValueError("Cumulative count mismatch")
        if project["windowDays"] is not None and sum(project["windowDays"].values()) != project["window"]:
            raise ValueError("14-day count mismatch")

from dashboard import publish_dashboard


def publish(source, out):
    old_index = out/"index.json"
    old = {e["file"]:e for e in json.loads(old_index.read_bytes())["editions"]} if old_index.exists() else {}
    editions = []
    previous = None
    errors = []
    files = [(json.loads(p.read_bytes())["updated"], p) for p in source.glob("editions/*/*/snapshot.json")]
    if not files:
        raise ValueError("No editions")
    for _, path in sorted(files):
        rel = path.relative_to(source)
        if not re.fullmatch(r"editions/\d{4}-\d{2}-\d{2}/\d+-\d+/snapshot\.json", rel.as_posix()):
            raise ValueError("Unexpected snapshot path")
        dest = out/rel
        raw = path.read_bytes()
        digest = hashlib.sha256(raw).hexdigest()
        data = json.loads(raw)
        audit(data)
        if previous != data["parentSha256"]:
            raise ValueError("Broken edition chain")
        previous = digest
        dest.parent.mkdir(parents=True,exist_ok=True)
        if dest.exists() and dest.read_bytes() != raw:
            raise ValueError("Refusing to replace existing edition")
        if not dest.exists():
            shutil.copyfile(path,dest)
        proof = dest.with_suffix(".json.ots")
        entry = {"file":rel.as_posix(),"sha256":digest,"updated":data["updated"],"projects":len(data["projects"])}
        old_entry = old.get(entry["file"],{})
        metrics_rel = Path(*rel.parts[1:])
        private_file = source / "metrics" / metrics_rel
        if private_file.exists():
            entry["dashboardSha256"] = publish_dashboard(private_file, out / "dashboards" / metrics_rel, data)
        elif old_entry.get("dashboardSha256"):
            raise ValueError("Previously published dashboard source missing")
        if old_entry.get("status") == "confirmed" and proof.exists() and old_entry["sha256"] == digest and hashlib.sha256(proof.read_bytes()).hexdigest() == old_entry.get("proofSha256"):
            editions.append({**old_entry, **entry})
            continue
        try:
            with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
                staging = Path(tmp)/"snapshot.json"
                staged_proof = staging.with_suffix(".json.ots")
                shutil.copyfile(dest, staging)
                if proof.exists():
                    read_receipt(dest, proof)
                    shutil.copyfile(proof, staged_proof)
                else:
                    subprocess.run(["ots","--no-cache","stamp","-m","1","--timeout","15",str(staging)],check=True,timeout=90)
                    read_receipt(staging, staged_proof)
                    shutil.copyfile(staged_proof, proof)
                subprocess.run(["ots","--no-cache","upgrade",str(staged_proof)],check=False,timeout=100)
                read_receipt(staging, staged_proof)
                staged_proof.replace(proof)
            entry.update(verify_receipt(dest,proof))
        except Exception as exc:
            print(f"Proof retry needed for {rel}: {exc}",file=sys.stderr)
            entry.update(status="unverified")
            errors.append(str(rel))
        if proof.exists():
            entry["proofSha256"] = hashlib.sha256(proof.read_bytes()).hexdigest()
        editions.append(entry)
    if set(old)-{e["file"] for e in editions}:
        raise ValueError("Missing previously published edition")
    old_index.write_text(json.dumps({"schema":1,"editions":editions},indent=2)+"\n")
    return 2 if errors else 0

if __name__ == "__main__":
    if sys.argv[1]=="verify":
        snapshot=Path(sys.argv[2])
        audit(json.loads(snapshot.read_bytes()))
        print(json.dumps(verify_receipt(snapshot,Path(sys.argv[3]))))
    else:
        sys.exit(publish(Path(sys.argv[1]), Path(sys.argv[2])))

