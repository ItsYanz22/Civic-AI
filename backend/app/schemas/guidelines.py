"""Schemas for Guidelines-Form Cross-Verification Module."""

from __future__ import annotations

from typing import List, Optional
from pydantic import BaseModel, Field


class RequirementVerificationItem(BaseModel):
    requirement_id: str = Field(description="Identifier such as REQ-1, REQ-2")
    requirement: str = Field(description="Description of the guideline requirement or condition")
    category: str = Field(default="General Eligibility", description="Category like Eligibility, Landholding, Income, Documentation")
    status: str = Field(description="Satisfied | Partially Satisfied | Not Satisfied | Unable to Verify")
    extracted_form_info: str = Field(description="Information found in the application form or statement that it is missing")
    form_field: str = Field(description="Specific field, column, or section in the form used to determine status")
    guideline_reference: str = Field(description="Guideline clause, section, or page reference supporting requirement")
    explanation: str = Field(description="Clear explanation of why this status was assigned")


class VerificationSummary(BaseModel):
    total_requirements: int = Field(description="Total number of requirements evaluated")
    satisfied: int = Field(description="Number of satisfied requirements")
    partially_satisfied: int = Field(description="Number of partially satisfied requirements")
    not_satisfied: int = Field(description="Number of unsatisfied requirements")
    unable_to_verify: int = Field(description="Number of requirements unable to verify")
    compliance_percentage: int = Field(default=0, description="Overall compliance score from 0 to 100")
    scheme_name: str = Field(default="Government Scheme", description="Identified or official scheme name")
    guideline_title: Optional[str] = None
    form_title: Optional[str] = None


class GuidelinesCrossVerifyResponse(BaseModel):
    session_id: str
    scheme_name: str
    summary: VerificationSummary
    requirements: List[RequirementVerificationItem]
    guideline_url: Optional[str] = None
    form_url: Optional[str] = None


class SampleSchemePreset(BaseModel):
    id: str
    title: str
    category: str
    guideline_filename: str
    form_filename: str
    description: str
