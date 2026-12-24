import hashlib

from app.database import SessionLocal
from app.models import Evidence
from tests.helpers import GENESIS, active_incident, add_note, auth, sha256_text


def test_note_and_file_evidence_form_a_valid_chain(client, user_token, guardian_token):
    iid = active_incident(client, user_token, "ev-valid-1")

    # 1) text note, with the browser-computed hash supplied by the client
    text = "Fictional demo note: I am near the park gate."
    r = add_note(client, user_token, iid, text, sha=sha256_text(text))
    assert r.status_code == 201
    first = r.json()["evidence"]
    assert first["sha256_client"] == first["sha256_server"] == sha256_text(text)
    assert first["previous_hash"] == GENESIS
    assert len(first["chain_hash"]) == 64 and first["chain_hash"] != first["previous_hash"]
    assert first["consent_confirmed"] is True

    # 2) synthetic audio file
    audio = b"RIFF-fake-audio-payload-for-tests-only"
    audio_hash = hashlib.sha256(audio).hexdigest()
    r = client.post(
        f"/api/incidents/{iid}/evidence",
        data={"kind": "audio", "description": "Synthetic voice note", "consent_confirmed": "true", "client_sha256": audio_hash},
        files={"file": ("synthetic-note.wav", audio, "audio/wav")},
        headers=auth(user_token),
    )
    assert r.status_code == 201
    second = r.json()["evidence"]
    assert second["previous_hash"] == first["chain_hash"]  # linked to the first item
    assert second["sha256_client"] == second["sha256_server"] == audio_hash

    # owner verifies: everything passes
    r = client.get(f"/api/incidents/{iid}/evidence/verify", headers=auth(user_token))
    assert r.status_code == 200
    verification = r.json()
    assert verification["valid"] is True
    assert verification["chain_length"] == 2
    assert all(item["ok"] and item["issues"] == [] for item in verification["items"])

    # the alerted guardian can list, verify and download the evidence
    r = client.get(f"/api/incidents/{iid}/evidence", headers=auth(guardian_token))
    assert r.status_code == 200
    listing = r.json()
    assert len(listing["evidence"]) == 2
    assert listing["integrity"]["valid"] is True
    assert "file_path" not in listing["evidence"][0]  # storage paths never leave the server

    r = client.get(f"/api/evidence/{second['id']}/download", headers=auth(guardian_token))
    assert r.status_code == 200 and r.content == audio
    r = client.get(f"/api/evidence/{first['id']}/download", headers=auth(guardian_token))
    assert r.status_code == 200 and r.content == text.encode("utf-8")

    # the verification was written to the audit trail
    report = client.get(f"/api/incidents/{iid}/report", headers=auth(user_token)).json()
    assert any(a["action"] == "evidence.verified" and a["detail"]["valid"] is True for a in report["audit_trail"])


def test_evidence_requires_consent_and_content(client, user_token):
    iid = active_incident(client, user_token, "ev-validate-1")

    assert add_note(client, user_token, iid, "no consent", consent=False).status_code == 400
    assert add_note(client, user_token, iid, "   ").status_code == 422  # blank note
    # audio without a file
    r = client.post(f"/api/incidents/{iid}/evidence", data={"kind": "audio", "consent_confirmed": "true"}, headers=auth(user_token))
    assert r.status_code == 422
    # malformed or wrong-length client hash is rejected
    assert add_note(client, user_token, iid, "bad hash", sha="zzzz").status_code == 422
    assert add_note(client, user_token, iid, "short hash", sha="a" * 63).status_code == 422
    # unsupported kind
    r = client.post(
        f"/api/incidents/{iid}/evidence",
        data={"kind": "video", "description": "x", "consent_confirmed": "true"},
        files={"file": ("clip.mp4", b"not-really-a-video", "video/mp4")},
        headers=auth(user_token),
    )
    assert r.status_code == 422

    # nothing invalid was stored
    listing = client.get(f"/api/incidents/{iid}/evidence", headers=auth(user_token)).json()
    assert listing["evidence"] == []
    assert listing["integrity"]["valid"] is True

    # a note without a client hash still gets a server hash and is valid
    r = add_note(client, user_token, iid, "note without client hash")
    assert r.status_code == 201
    ev = r.json()["evidence"]
    assert ev["sha256_client"] == ev["sha256_server"] == sha256_text("note without client hash")


def test_client_server_hash_mismatch_is_flagged(client, user_token):
    iid = active_incident(client, user_token, "ev-mismatch-1")
    r = add_note(client, user_token, iid, "tampered in transit", sha="b" * 64)
    assert r.status_code == 201
    r = client.get(f"/api/incidents/{iid}/evidence/verify", headers=auth(user_token))
    verification = r.json()
    assert verification["valid"] is False
    assert verification["items"][0]["ok"] is False
    assert "client_server_hash_mismatch" in verification["items"][0]["issues"]
    assert verification["items"][0]["checks"]["client_hash_matches"] is False


def test_tampered_file_is_detected_and_honest_items_stay_valid(client, user_token, guardian_token):
    iid = active_incident(client, user_token, "ev-tamper-file-1")
    honest = add_note(client, user_token, iid, "first note stays untouched").json()["evidence"]
    target = add_note(client, user_token, iid, "second note will be altered").json()["evidence"]

    # demo tool simulates an attacker appending bytes to the stored file
    r = client.post(f"/api/incidents/{iid}/evidence/{target['id']}/tamper-demo", headers=auth(user_token))
    assert r.status_code == 200

    r = client.get(f"/api/incidents/{iid}/evidence/verify", headers=auth(guardian_token))
    assert r.status_code == 200
    verification = r.json()
    assert verification["valid"] is False
    by_id = {item["evidence_id"]: item for item in verification["items"]}
    bad = by_id[target["id"]]
    assert bad["ok"] is False and "file_modified" in bad["issues"]
    assert bad["checks"]["file_hash"] is False
    assert bad["checks"]["signature"] is True  # the database record itself is still intact
    assert by_id[honest["id"]]["ok"] is True

    # the failed check and the simulated tampering are both in the audit trail
    report = client.get(f"/api/incidents/{iid}/report", headers=auth(user_token)).json()
    assert any(a["action"] == "evidence.tamper_simulated" for a in report["audit_trail"])
    assert any(a["action"] == "evidence.verified" and a["detail"]["valid"] is False for a in report["audit_trail"])


def test_database_only_tamper_is_detected_by_signature(client, user_token):
    iid = active_incident(client, user_token, "ev-tamper-db-1")
    ev = add_note(client, user_token, iid, "database tamper test").json()["evidence"]

    # simulate someone editing a hash directly in the database
    db = SessionLocal()
    try:
        row = db.get(Evidence, ev["id"])
        row.chain_hash = "f" * 64
        db.commit()
    finally:
        db.close()

    verification = client.get(f"/api/incidents/{iid}/evidence/verify", headers=auth(user_token)).json()
    assert verification["valid"] is False
    issues = verification["items"][0]["issues"]
    assert "chain_hash_mismatch" in issues
    assert "signature_invalid" in issues  # the attacker cannot re-sign without the server secret


def test_owner_can_delete_all_evidence_for_retention(client, user_token, guardian_token):
    iid = active_incident(client, user_token, "ev-delete-1")
    add_note(client, user_token, iid, "note one")
    add_note(client, user_token, iid, "note two")

    # a guardian cannot delete the owner's evidence
    assert client.delete(f"/api/incidents/{iid}/evidence", headers=auth(guardian_token)).status_code == 403

    r = client.delete(f"/api/incidents/{iid}/evidence", headers=auth(user_token))
    assert r.status_code == 200
    assert r.json()["deleted_records"] == 2 and r.json()["deleted_files"] == 2

    listing = client.get(f"/api/incidents/{iid}/evidence", headers=auth(user_token)).json()
    assert listing["evidence"] == []
    assert listing["integrity"]["valid"] is True and listing["integrity"]["chain_length"] == 0

    report = client.get(f"/api/incidents/{iid}/report", headers=auth(user_token)).json()
    assert any(a["action"] == "evidence.deleted" for a in report["audit_trail"])
    assert report["evidence"] == []
