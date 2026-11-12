"""Utility script to generate sample application form PDFs for cross-verification testing."""
import os
from pathlib import Path
import pymupdf as fitz

DATA_DIR = Path(__file__).resolve().parent.parent / "data" / "sample_forms"
DATA_DIR.mkdir(parents=True, exist_ok=True)

PM_KISAN_FORM_TEXT = """
MINISTRY OF AGRICULTURE & FARMERS WELFARE
GOVERNMENT OF INDIA
APPLICATION FORM - PRADHAN MANTRI KISAN SAMMAN NIDHI (PM-KISAN)
Form Serial No: PMK-2026-UP-88412
Date of Application: 15 January 2026

SECTION 1: APPLICANT DEMOGRAPHIC DETAILS
1. Full Name: Ramesh Chandra Patel
2. Father's / Husband's Name: Sh. Harish Patel
3. Gender: Male
4. Date of Birth: 14 August 1982 (Age: 43 years)
5. Social Category: OBC
6. Farmer Category: Small & Marginal Cultivator (Active Farmer)
7. Residential Address: Village Rampur, Post Sevapuri, Dist: Varanasi, Uttar Pradesh - 221405
8. Mobile Number: +91 98765 43210

SECTION 2: IDENTIFICATION & BANK ACCOUNT PARTICULARS
9. Aadhaar Number: [FIELD LEFT BLANK - NOT PROVIDED]
10. Bank Account Name: Ramesh Chandra Patel
11. Bank Name: State Bank of India (Varanasi Branch)
12. Account Number: 30291823901
13. IFSC Code: SBIN0001234
14. Account Type: Savings Bank Account (Active, Aadhaar-seed pending)

SECTION 3: LANDHOLDING & CULTIVATION DETAILS
15. Land Location: Revenue Village Rampur, Tehsil Sadar
16. Land Record / Khata Number: Khata No. 58
17. Khasra / Survey Number: Khasra No. 142/2
18. Total Cultivable Land Area: 1.4 Hectares (Cultivable Agricultural Land)
19. Ownership Type: Single Owner (Ancestral agricultural land registered in 2017)
20. Land Title Registry Date: 12 April 2017

SECTION 4: MANDATORY EXCLUSION CRITERIA SELF-DECLARATION
21. Is the applicant or any family member an Institutional Landholder? NO
22. Has applicant or family held any Constitutional Post? NO
23. Is applicant/family a former or current Minister, MP, MLA, Mayor or Zilla Panchayat Chair? NO
24. Is applicant a serving or retired officer/employee of Central/State Govt or PSE? NO
25. Is applicant a retired pensioner whose monthly pension is Rs 10,000 or more? NO
26. Did applicant or spouse pay Income Tax in assessment year 2024-25 or 2025-26? NO
27. Is applicant a registered Professional (Doctor, Engineer, Lawyer, CA, Architect)? NO

APPLICANT SIGNATURE & VERIFICATION
I hereby certify that all information supplied above is true and that I am a bonafide small farmer family.
Signature: R. C. Patel
"""

PMAY_FORM_TEXT = """
MINISTRY OF HOUSING AND URBAN AFFAIRS (MOHUA)
PRADHAN MANTRI AWAS YOJANA (URBAN) - BENEFICIARY APPLICATION FORM
Application Ref: PMAY-U-2026-DEL-10928
Submission Date: 20 February 2026

SECTION 1: APPLICANT IDENTITY & FAMILY
1. Name of Head of Family: Rajesh Kumar Verma
2. Spouse Name: Sunita Devi Verma
3. Religion / Caste: General / Minorities
4. Current Residence Address: Gali No. 4, Shakarpur, East Delhi, New Delhi - 110092
5. Domicile / Residence Proof: Voter Identity Card & Ration Card (East Delhi)
6. Aadhaar Number of Head: 4521 8892 1029 (Verified)
7. Aadhaar Number of Spouse: 7712 3901 4452 (Verified)

SECTION 2: HOUSING & LAND STATUS
8. Existing Housing Condition: Kutcha / Temporary rented single room
9. Does applicant or any family member own a pucca house in India? NO (Self-Declaration attached)
10. Proposed Property Ownership: Registered exclusively in the name of Rajesh Kumar Verma (Male sole owner)
    [NOTE: Female co-ownership / name of female head NOT incorporated in property deed]

SECTION 3: INCOME & ECONOMIC CLASSIFICATION
11. Primary Occupation: Daily wage carpenter
12. Annual Household Income: Rs. 2,10,000 (Two Lakh Ten Thousand Rupees)
13. Beneficiary Income Category Claimed: EWS (Economically Weaker Section - Ceiling Rs 3,00,000)
14. Income Certificate Attached: YES
    - Certificate Issuing Authority: Tehsildar Office, Sub-Division Preet Vihar
    - Certificate Issuance Date: 10 September 2025 (163 days old at time of application; exceeds 90-day threshold)

SECTION 4: BANK ACCOUNT PARTICULARS
15. Bank Name: Punjab National Bank
16. Account Number: 0192000109283719
17. IFSC Code: PUNB0019200

APPLICANT VERIFICATION
Signature of Applicant: Rajesh K. Verma
"""

def create_pdf(text: str, output_path: Path):
    doc = fitz.open()
    # Add page
    page = doc.new_page(width=595, height=842) # A4
    rect = fitz.Rect(40, 40, 555, 802)
    page.insert_textbox(rect, text.strip(), fontsize=10, fontname="helv", color=(0.1, 0.1, 0.15))
    doc.save(str(output_path))
    doc.close()
    print(f"Created: {output_path}")

def main():
    create_pdf(PM_KISAN_FORM_TEXT, DATA_DIR / "pmkisan_sample_application_form.pdf")
    create_pdf(PMAY_FORM_TEXT, DATA_DIR / "pmay_sample_application_form.pdf")

if __name__ == "__main__":
    main()
