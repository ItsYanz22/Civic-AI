import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from httpx import AsyncClient
from app.core.state import session_store

@pytest.mark.asyncio
async def test_list_sample_guideline_presets(client: AsyncClient):
    resp = await client.get("/api/v1/guidelines/samples")
    assert resp.status_code == 200
    data = resp.json()
    assert isinstance(data, list)
    assert len(data) >= 2
    preset_ids = [p["id"] for p in data]
    assert "pmkisan" in preset_ids
    assert "pmay" in preset_ids


@pytest.mark.asyncio
async def test_download_sample_guideline_and_form(client: AsyncClient):
    resp_g = await client.get("/api/v1/guidelines/samples/pmkisan/download-guideline")
    assert resp_g.status_code == 200
    assert "application/pdf" in resp_g.headers["content-type"]

    resp_f = await client.get("/api/v1/guidelines/samples/pmkisan/download-form")
    assert resp_f.status_code == 200
    assert "application/pdf" in resp_f.headers["content-type"]


@pytest.mark.asyncio
async def test_cross_verify_missing_inputs_returns_400(client: AsyncClient):
    # No guideline, no form
    resp = await client.post("/api/v1/guidelines/cross-verify", data={})
    assert resp.status_code == 400

    # Guideline sample provided but no form
    resp2 = await client.post(
        "/api/v1/guidelines/cross-verify",
        data={"guideline_sample_id": "pmkisan"},
    )
    assert resp2.status_code == 400
    assert "form" in resp2.text.lower()


@pytest.mark.asyncio
async def test_cross_verify_success_with_samples(client: AsyncClient):
    fake_ai_output = {
        "scheme_name": "PM-KISAN Samman Nidhi",
        "requirements": [
            {
                "requirement_id": "REQ-1",
                "requirement": "Applicant must be an eligible farmer owning cultivable land.",
                "category": "Landholding",
                "status": "Satisfied",
                "extracted_form_info": "1.4 Hectares cultivable land, Khasra 142/2",
                "form_field": "Land Details / Khasra No.",
                "guideline_reference": "Operational Guidelines Section 2.1",
                "explanation": "Applicant holds 1.4 hectares within the 2-hectare eligibility ceiling."
            },
            {
                "requirement_id": "REQ-2",
                "requirement": "Mandatory Aadhaar details must be provided.",
                "category": "Identity",
                "status": "Not Satisfied",
                "extracted_form_info": "[FIELD LEFT BLANK - NOT PROVIDED]",
                "form_field": "Section 2, Item 9 (Aadhaar Number)",
                "guideline_reference": "Section 3.1 Clause (a)",
                "explanation": "Aadhaar number field was left blank by applicant."
            },
            {
                "requirement_id": "REQ-3",
                "requirement": "Must not be an institutional landholder.",
                "category": "Exclusion Criteria",
                "status": "Satisfied",
                "extracted_form_info": "Self-declaration confirmed: NO",
                "form_field": "Section 4, Item 21",
                "guideline_reference": "Section 2.2 Exclusions",
                "explanation": "Applicant explicitly declared not being an institutional landholder."
            },
            {
                "requirement_id": "REQ-4",
                "requirement": "Attestation of local Patwari report required.",
                "category": "Documentation",
                "status": "Partially Satisfied",
                "extracted_form_info": "Patwari verification seal pending",
                "form_field": "Verification Section",
                "guideline_reference": "Section 5, Verification",
                "explanation": "Local Patwari seal has not yet been stamped."
            },
            {
                "requirement_id": "REQ-5",
                "requirement": "Land transfer eligibility prior to cut-off date.",
                "category": "Eligibility",
                "status": "Unable to Verify",
                "extracted_form_info": "Ancestral land, transfer date unclear",
                "form_field": "Land Title Registry Date",
                "guideline_reference": "Section 2.1(d)",
                "explanation": "Cannot ascertain whether recent land transfer complies with cut-off date."
            }
        ]
    }

    with patch("app.services.cross_verification_service._call_gemini_cross_verify", AsyncMock(return_value=fake_ai_output)):
        data = {
            "guideline_sample_id": "pmkisan",
            "form_sample_id": "pmkisan",
            "language": "English",
            "provider": "gemini"
        }
        resp = await client.post("/api/v1/guidelines/cross-verify", data=data)
        assert resp.status_code == 200
        result = resp.json()

        assert "session_id" in result
        assert result["scheme_name"] == "PM-KISAN Samman Nidhi"
        summary = result["summary"]
        assert summary["total_requirements"] == 5
        assert summary["satisfied"] == 2
        assert summary["not_satisfied"] == 1
        assert summary["partially_satisfied"] == 1
        assert summary["unable_to_verify"] == 1

        reqs = result["requirements"]
        assert len(reqs) == 5
        assert reqs[0]["status"] == "Satisfied"
        assert reqs[1]["status"] == "Not Satisfied"
        assert reqs[2]["status"] == "Satisfied"
        assert reqs[3]["status"] == "Partially Satisfied"
        assert reqs[4]["status"] == "Unable to Verify"


@pytest.mark.asyncio
async def test_cross_verify_with_session_id(client: AsyncClient):
    fake_session_id = "test-session-123"
    session_store[fake_session_id] = [
        {
            "role": "user",
            "content": "Document Text:\n---\nApplicant: Ramesh Patel\nAadhaar: Missing\nLand: 1.5 Hectares\n---\nPerform the following tasks:"
        },
        {"role": "assistant", "content": "{}"}
    ]

    fake_ai_output = {
        "scheme_name": "PM-KISAN",
        "requirements": [
            {
                "requirement_id": "REQ-1",
                "requirement": "Valid landholding",
                "category": "Land",
                "status": "Satisfied",
                "extracted_form_info": "Land: 1.5 Hectares",
                "form_field": "Land",
                "guideline_reference": "Sec 2",
                "explanation": "Satisfied"
            }
        ]
    }

    with patch("app.services.cross_verification_service._call_gemini_cross_verify", AsyncMock(return_value=fake_ai_output)):
        data = {
            "guideline_sample_id": "pmkisan",
            "session_id": fake_session_id,
            "language": "English",
            "provider": "gemini"
        }
        resp = await client.post("/api/v1/guidelines/cross-verify", data=data)
        assert resp.status_code == 200
        body = resp.json()
        assert body["summary"]["total_requirements"] == 1
        assert body["summary"]["satisfied"] == 1
