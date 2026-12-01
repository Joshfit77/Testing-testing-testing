# Meal photo: preliminary intellectual-property and licensing note

Prepared 1 December 2026 for a qualified patent attorney's freedom-to-operate review.

**This is not legal advice and not a clearance or freedom-to-operate opinion.** It is a research aid. Every number,
date and status below must be re-checked at source before anyone relies on it.

## How far to trust the search

The research environment could not open any patent or trademark register directly (its network allowed only
`api.anthropic.com` and `world.openfoodfacts.org`). So:

- **Opened directly:** the two Open Food Facts pages in section 4.
- **Everything else:** search-engine snippets of Google Patents, Justia, USPTO PDF and uspto.report pages. Status
  values are Google Patents' estimates, not USPTO legal status.
- **Claims:** the full text of an independent claim was not retrieved for any patent. The last column of the table
  says what was actually seen.

For direct verification these hosts are needed: patents.google.com, patents.justia.com, ppubs.uspto.gov,
tsdr.uspto.gov, www.anthropic.com, fdc.nal.usda.gov, opendatacommons.org.

## 1. Patents and published applications that appear relevant

| Number | Title | Assignee | Year | Status (as seen) | What the claims appear to require | Where seen |
|---|---|---|---|---|---|---|
| US 9,734,426 B2 | Automated food recognition and nutritional estimation with a personal mobile electronic device | SRI International | Priority 2014; granted 2017 | Active; adjusted expiry 2035-06-27 | Claim 1 (paraphrase of a snippet): stored instructions that analyse one image at multiple resolution scales to find food regions, identify the food by semantic comparison with known food, and output its name | patents.google.com/patent/US9734426B2 |
| US 9,916,520 B2 | Same title | SRI International | Filed 2014; granted 2018 | Not seen directly (family table shows 2035-10-02) | Independent claim not retrieved. Dependent claims seen: context data (location checked against a map, time of day); salient regions at two or more scales | image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/9916520 |
| US 8,439,683 B2 | Food recognition using visual analysis and speech recognition | SRI International | Priority 2009; granted 2013 | Active; estimated 2031-07-04 | Abstract only: device receives a voice or text description of the food plus images. Continuation US 2018/0075774 A1 shown as abandoned | patents.google.com/patent/US8439683 |
| US 9,659,225 B2 | Restaurant-specific food logging from images | Microsoft Technology Licensing | Filed 2014; granted 2017 | Active; adjusted expiry 2034-08-13 | Opening of claim 1 only: a process receiving a single meal image of multiple food items (rest truncated). Claim 2: the meal source is a particular restaurant | patents.google.com/patent/US9659225B2/en |
| US 9,977,980 B2 (pub. US 2017/0323174 A1) | Food logging from images | Microsoft Technology Licensing | Priority 2014; granted 2018 | Active; anticipated 2034-02-12 | Claims not retrieved | patents.google.com/patent/US20170323174A1/en |
| US 11,942,208 B2 (family WO 2021/236884 A1) | Food-recognition systems and methods | Passio Inc. | Priority 2020; granted 2024-03-26 | "Active" seen on the family page only | Abstract: a mobile engine identifying foods in real time in a video stream. WO claim fragment: multiple-object detector plus classifier. Granted claim 1 not retrieved | image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/11942208 |
| US 12,141,980 B2 (pub. US 2022/0028083 A1) | Device and method for determining and displaying nutrient content and/or value of a food item | SNAQ AG | Priority 2018; granted 2024-11-12 | Not seen | Abstract only: at least one optical sensor acquiring an image of an arrangement comprising the food item | image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/12141980 |
| US 8,605,952 B2 | Dietary assessment system and method | Purdue Research Foundation (US government rights noted) | Priority 2008; granted 2013 | Active; anticipated 2029-09-03; 11.5-year fee not confirmed | Description only: mobile photos before and after eating; identify each item and estimate volume | patents.google.com/patent/US8605952 |
| US 8,625,889 B2 | System for food recognition method using portable devices having digital cameras | Samsung Electronics, reassigned to Samsung Eletrônica da Amazônia | Filed 2010; granted 2014 | Expired, fee related | Description: segments each food on the plate; identifies from a pre-set menu | patents.google.com/patent/US8625889 |
| US 9,349,297 B1 / US 9,892,656 B2 | System and method for nutrition analysis using food image recognition | Fitly Inc. (2018 security interest to Arrow Electronics) | 2015 to 2016 | Both expired, fee related | Claims not retrieved | patents.google.com/patent/US9349297B1/en |
| US 11,830,603 | System and method for providing nutrition information using artificial intelligence | doinglab Corp. | Filed and granted 2023 | Not seen | Abstract: a server detects foods in a received image, confirms names with a learning model, maps to stored food data | patents.justia.com/patent/11830603 |
| US 9,165,398 (WO 2012/115297 A1 listed as LG Electronics) | Analysis of food items captured in digital images | LG for the WO; US assignee and family link not confirmed | WO filed 2011; US granted 2015 | Not seen | Abstract: before and after meal images; intake from the volume difference | image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/9165398 |

- **MyFitnessPal / Under Armour:** only non-image filings were found, and no photo-recognition patent assigned to
  MyFitnessPal: US 11,663,926 B2 (food categorization); US 11,887,719 B2 and US 12,417,837 B2 (food knowledge graph);
  US 11,915,331 B2 (restaurant matching; chain Under Armour → UA Connected Fitness → MyFitnessPal, Inc.; 2024 security
  interest to JPMorgan Chase); US 10,559,223 B2 (food description processing, Under Armour).
- **FitNow (Lose It!):** US 2018/0144104 A1 and EP 3324414 A1, "Computer-implemented methods and systems for
  determining data associated with captured images", priority 2016. Seen only in a citation table; status and claims
  not verified.
- **Seen but not assessed:** Medibotics LLC (wearable food-imaging family, for example US 9,254,099 B2), US 10,856,807
  B2 (assignee field blank), US 2025/0273319 A1, Samsung US 10,521,903 B2.
- **Nothing found for:** Google (2015 press reported an "Im2Calories" filing; no number located), Apple, Foodvisor,
  Azumio, Bite AI / Bitesnap, Viome. For Nutrino, only US 2014/0255882 A1, a recommendation engine.

No claim text seen was expressly directed to a general-purpose multimodal model with user confirmation. That means
little given how few claims were retrieved.

## 2. Cal AI's owner

**Not found.** No patent or published application surfaced for Viral Development LLC (the entity on the App Store
copyright line) or for the founders' names. The search was by keyword over Google Patents, Justia, uspto.report and
USPTO PDFs, which is not a true assignee search, and applications stay unpublished for about 18 months. TechCrunch
reported that MyFitnessPal announced its acquisition of Cal AI on 2 March 2026, so MyFitnessPal's portfolio is the
relevant one. (Press report, not verified against a filing.)

## 3. Trademarks (aggregator data, not USPTO TSDR)

- **CAL AI:** two US applications seen; registration not verified. Serial 99001636, filed 2025-01-16, owner California
  Intelligence Inc, for nutrition-tracking software (Justia; status "New Application", possibly stale). Serial
  99039125, filed 2025-02-12, applicant Viral Development LLC (uspto.report; status and goods not seen). Unrelated:
  CAL.AI, Serial 97574770, Bayer AG.
- **MYFITNESSPAL:** Reg. 4,316,273 (Serial 85681428), registered 2013-04-09, owner MyFitnessPal, Inc.; Sections 8 and
  15 accepted, renewal reported 2023. Earlier Reg. 3,872,768 cancelled 2017.
- **LOSE IT!:** FitNow, Inc.; Reg. 5,064,486 (Serial 85666822) shown as registered. The 2011 registration number
  conflicts between aggregators (3900303 vs 3900304).
- **SNAP IT:** one low-reliability aggregator shows Serial 87094402, Reg. 5,525,384, cancelled 2025-02-07; owner not
  confirmed. Not verified.
- **MEAL SCAN:** no MyFitnessPal or Passio filing found. MEALSCAN.COM, Reg. 5,937,727 (Syngetics Inc.), covers
  care-centre food-service software.
- **CALORIE MAMA:** not verified; no record found.

The app calls its feature "Meal photo" and uses none of these names.

## 4. Licences for the data and model the feature uses

- **Open Food Facts** (opened directly: world.openfoodfacts.org/terms-of-use and world.openfoodfacts.org/data): the
  database is under the ODbL, individual contents under the Database Contents License, product images under CC BY-SA.
  Commercial use is allowed. Attribution to Open Food Facts with a link and a licence notice is required. Publicly
  using an adapted database means offering it under the ODbL; OFF's knowledge base says combining OFF data with other
  databases requires the combined database to be open. The ODbL has a "Produced Work" carve-out; whether a merged or
  cached store is a "Derivative Database" is a question for counsel. API rule: one call per real user scan; bulk
  dumps otherwise.
- **USDA FoodData Central** (snippets): public domain, published under CC0 1.0; no permission needed. USDA asks users
  to cite it: "U.S. Department of Agriculture, Agricultural Research Service. FoodData Central, 2019.
  fdc.nal.usda.gov."
- **Anthropic Commercial Terms** (anthropic.com/legal/commercial-terms; not opened; wording per Anthropic-hosted PDFs
  and an unofficial mirror): the customer retains its inputs and owns its outputs; Anthropic assigns its rights, if
  any, in outputs, subject to compliance with the terms; Anthropic may not train on customer content. The Usage
  Policy and Service Specific Terms were not reviewed.

## 5. Litigation and enforcement

- No patent suit specific to photo calorie counting was found against Cal AI, MyFitnessPal, Passio or Lose It!.
- *Illumidine, Inc. v. Fitly, Inc.*, W.D. Tex. 1:24-cv-00082, filed 2024-01-23 (Justia docket). A secondary source
  says it asserted US 9,782,027 B2 and US 10,085,598 B2 against a smart plate product and was voluntarily dismissed
  without prejudice; not confirmed against the docket.
- Older adjacent suits (snippets): *Epic Technology v. FitNow* (2015, barcode nutrition lookup); *DietGoal*
  (invalidated under *Alice*); *Dynamic Nutrition v. Fatsecret* (2017).

## What could not be verified

- The full independent-claim text of every patent listed.
- USPTO maintenance-fee and legal status of every patent.
- Which SRI publication (US 2016/0063692 A1 or US 2016/0063734 A1) matches which grant.
- Any Google, Apple, Foodvisor, Azumio, Bite AI, Viome or Cal AI patent filing.
- FitNow's application status; the LG US family link; the Illumidine patent numbers and outcome.
- Every trademark status, especially CAL AI, SNAP IT, MEAL SCAN and CALORIE MAMA.
- The current text of Anthropic's terms on the live page.
