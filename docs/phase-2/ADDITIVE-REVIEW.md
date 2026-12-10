# Additive analysis: review of classes and claims

Phase 2, founder approval E. Date: 2 December 2026.

**This is an engineering review. It is not a scientific or regulatory sign-off, and no qualified person has reviewed
it.** Section 5 lists everything that needs one. The membership redesign was not started.

## 1. What was checked and how

| Checked | How | Result |
|---|---|---|
| The class shown for each of the 95 additives the app describes (colour, sweetener, sugar alcohol, preservative, emulsifier, thickener or stabiliser, flavour enhancer, other) | Each name, number and role read against the structure of Regulation (EC) No 1333/2008, Annex II, Part B, and the class groups of the UK Food Standards Agency's "Approved additives and E numbers" table | No wrong class found. One name made more exact (section 3) |
| The rule that classes an additive the app does not describe, from its number alone | The same | Consistent. It classes only where the number settles it and files everything else under "Other" |
| US colour names on labels (Red 40, Yellow 5, Yellow 6, Blue 1, Red 3) | The FDA's summary table of certified colours | All five point at the right colour |
| Every statement about health in the 84 evidence entries | Each must name a regulation, a scientific body or a named journal paper; anything about cancer, DNA or toxicity must cite a scientific body's assessment | Holds for all 84. The sources themselves were checked on 3 November 2026 (`docs/ADDITIVE_EVIDENCE_SOURCES.md`) and were not re-checked now |
| Additives the app has not reviewed | Shown as "Insufficient information" with no assessment and no source | Holds (11 described additives, and any other number) |

**How far to trust it.** The development environment cannot open EUR-Lex, EFSA, the FDA or the Codex site, so no
primary document was read. Web searches on 2 December 2026 confirmed, from search results quoting those pages:

- Annex II, Part B is divided into 1. Colours, 2. Sweeteners, 3. Additives other than colours and sweeteners, and the
  colours table begins E 100 Curcumin, E 101 Riboflavins, E 102 Tartrazine.
- The EU authorises 19 sweeteners; the polyols are sorbitols, mannitol, isomalt, maltitols, lactitol, xylitol and
  erythritol, with polyglycitol syrup counted alongside them.
- The UK table lists E 200, E 210, E 220, E 280, E 284 and E 285 among preservatives, and the EU list contains
  E 249, E 252, E 620 and E 635.
- The FDA's table pairs FD&C Yellow No. 5 with tartrazine (E 102), Yellow No. 6 with Sunset Yellow FCF (E 110), Red
  No. 3 with erythrosine (E 127), Red No. 40 with Allura Red AC (E 129) and Blue No. 1 with Brilliant Blue FCF (E 133).

Not confirmed by search: the Codex entries for INS 443 and INS 924a, and the full list of numbers in each range.
Those rest on engineering knowledge of the lists and are items for the reviewer.

## 2. The classing rules

| Class shown | Rule in the app | Basis |
|---|---|---|
| Colours | E 100 to E 180. Calcium carbonate (E 170) is filed under "Other" because it is also listed for other uses | Annex II, Part B, 1 |
| Sweeteners | E 950 to E 969, except the polyols | Annex II, Part B, 2 |
| Sugar alcohols (polyols) | E 420, E 421, E 953, E 964, E 965, E 966, E 967, E 968 | Annex II, Part B, 2; polyol labelling rule in Regulation (EU) No 1169/2011 |
| Preservatives | E 200 to E 252 and E 280 to E 285 (sorbates, benzoates, sulphites, nitrites and nitrates, propionates, borates) | Class groups of the UK table; Codex class names |
| Flavour enhancers | E 620 to E 635 (glutamates and ribonucleotides) | The same |
| Emulsifiers; thickeners and stabilisers | Only from the role written in the app's own list, never from the number: the E 400s mix emulsifiers with thickeners | Deliberate |
| Other | Everything else, including acids (E 260 to E 297), antioxidants, raising agents, glazing agents and any number the app does not describe | Deliberate: no class is guessed |

A synthetic colour is marked "synthetic" (18 dyes). No plant, mineral or animal colour is marked.

`tests/unit/additive-classes.test.ts` holds these rules, the five US names, and the three "no claim without a source"
rules in section 1.

## 3. Changed

- **E 500.** The name read "Sodium carbonates (baking soda)". Baking soda is one of the three sodium carbonates, so it
  now reads "Sodium carbonates (including baking soda)".

Nothing else was changed. No class, evidence statement or source was altered.

## 4. The 11 described additives with no assessment

The app names these and says what they do, and shows "Insufficient information" where an assessment would be:
E 150a plain caramel, E 170 calcium carbonate, E 422 glycerol, E 460 cellulose, E 472e DATEM, E 476 polyglycerol
polyricinoleate, E 503 ammonium carbonates, E 509 calcium chloride, E 627 disodium guanylate, E 631 disodium
inosinate, E 635 disodium 5′-ribonucleotides. Adding an assessment for any of them needs a named source and is a
job for the reviewer, not for engineering.

## 5. For a qualified reviewer

Who: a food scientist, registered dietitian or regulatory-affairs specialist. Nothing below has been reviewed.

**Classes.**

1. Confirm the rules in section 2 against the current consolidated Regulation (EC) No 1333/2008 and Codex CXG 36-1989.
2. **E 443 (brominated vegetable oil) and E 924 (potassium bromate)** are not authorised in the EU, so strictly they
   have no "E" number: 443 and 924a are Codex INS numbers. The app shows them as E 443 and E 924 because the product
   database (Open Food Facts) tags them that way. Decide whether they should read "INS 443" and "INS 924".
3. **E 171 (titanium dioxide)** is shown as a colour. It has not been authorised in EU food since 2022 (the evidence
   entry says so). Confirm the wording.
4. The "synthetic" mark on 18 dyes: confirm the list (E 102, 104, 110, 122, 123, 124, 127, 128, 129, 131, 132, 133,
   142, 143, 151, 154, 155, 180), and whether E 150c and E 150d (made with ammonia) should carry a note of their own.
5. Roles that are a simplification, where an additive does several jobs: E 451 triphosphates (shown as stabiliser),
   E 500 (raising agent), E 290 (carbonation or packaging gas), E 322 lecithins (emulsifier; also an antioxidant).

**Scientific and regulatory claims.** Every statement the app makes that is anything other than "no established
concern". 22 statements cover 48 additives; the other 36 reviewed additives say only that regulators found no
concern at permitted levels. The words are the app's own, printed from its data by
`scripts/additive-review-table.mts`. For each: is it accurate, current, fairly worded, and is the source the right
one? Regulatory positions change (several EFSA re-evaluations of sweeteners are still in progress).

| # | Additives | Shown as | What the app says | Sources cited |
|---|---|---|---|---|
| 1 | E 102 Tartrazine | Regulatory warning / Limited or conflicting | **Regulators:** In the EU, foods containing this colour must carry the warning "may have an adverse effect on activity and attention in children". **Concern:** A 2007 UK study linked mixtures of six colours (given with the preservative sodium benzoate) to increased hyperactivity in some children. EFSA (2008) judged the evidence limited and said it couldn't be used to change acceptable daily intakes. EU law nevertheless requires the warning on foods containing these colours. **Who:** Children (activity and attention); rarely, people sensitive to tartrazine. **Amount:** The study tested mixtures at amounts children could eat; how much is eaten matters. | Regulation (EC) No 1333/2008 on food additives (EU); McCann et al. (2007), The Lancet: food additives and hyperactive behaviour in children (the "Southampton study"); EFSA (2008): opinion on the McCann et al. (2007) study of food additives and children's behaviour |
| 2 | E 104 Quinoline yellow; E 110 Sunset yellow FCF; E 122 Azorubine (carmoisine); E 124 Ponceau 4R; E 129 Allura red AC | Regulatory warning / Limited or conflicting | **Regulators:** In the EU, foods containing this colour must carry the warning "may have an adverse effect on activity and attention in children". **Concern:** A 2007 UK study linked mixtures of six colours (given with the preservative sodium benzoate) to increased hyperactivity in some children. EFSA (2008) judged the evidence limited and said it couldn't be used to change acceptable daily intakes. EU law nevertheless requires the warning on foods containing these colours. **Who:** Children (activity and attention). **Amount:** The study tested mixtures at amounts children could eat; how much is eaten matters. | Regulation (EC) No 1333/2008 on food additives (EU); McCann et al. (2007), The Lancet: food additives and hyperactive behaviour in children (the "Southampton study"); EFSA (2008): opinion on the McCann et al. (2007) study of food additives and children's behaviour |
| 3 | E 127 Erythrosine | Regulatory warning / Limited or conflicting | **Regulators:** The US FDA revoked its authorization in food in January 2025 (food makers must reformulate by January 2027). In the EU it's permitted only in a few products, such as cocktail cherries. **Concern:** The FDA acted under a law that bans additives found to cause cancer in animals (thyroid tumours in male rats at high doses); it states those findings don't apply to people. **Who:** No established effect in people at typical intakes. **Amount:** The rat findings were at high doses. | US FDA (2025): revocation of Red No. 3 in food and ingested drugs; Regulation (EC) No 1333/2008 on food additives (EU) |
| 4 | E 171 Titanium dioxide | Regulatory warning / Uncertain: a concern couldn't be ruled out | **Regulators:** No longer authorised as a food additive in the EU since 2022. Its status differs in other countries. **Concern:** EFSA (2021) couldn't rule out damage to genetic material (genotoxicity) from titanium dioxide particles, so it couldn't set a safe daily intake. **Who:** Everyone (no safe intake could be set). **Amount:** Absorption is low, but particles can build up in the body; no safe threshold could be established. | EFSA (2021): Titanium dioxide: E171 no longer considered safe when used as a food additive; Commission Regulation (EU) 2022/63 (titanium dioxide) |
| 5 | E 120 Carmine (cochineal) | Established concern under specified conditions / Strong, for the people and amounts named | **Concern:** Rare allergic reactions, including severe ones, have been reported; the US requires it to be named on labels. Made from insects, so not vegetarian or vegan. **Who:** People allergic to carmine. **Amount:** Allergic people can react to small amounts. | US Code of Federal Regulations, 21 CFR 73.100: cochineal extract and carmine (must be declared by name on food labels) |
| 6 | E 150C Ammonia caramel | Evidence mixed or limited / Limited or conflicting | **Concern:** Can contain 4-methylimidazole (4-MEI), which IARC classifies as possibly carcinogenic (Group 2B, from animal studies). **Who:** Unclear at typical intakes. **Amount:** Yes: assessments depend on the amount consumed. | IARC Monographs volume 101: 4-methylimidazole (Group 2B) |
| 7 | E 150D Sulphite ammonia caramel | Evidence mixed or limited / Limited or conflicting | **Concern:** Can contain 4-methylimidazole (4-MEI), which IARC classifies as possibly carcinogenic (Group 2B, from animal studies). **Who:** Unclear at typical intakes. **Amount:** Yes: assessments depend on the amount consumed. | IARC Monographs volume 101: 4-methylimidazole (Group 2B) |
| 8 | E 211 Sodium benzoate | Evidence mixed or limited / Limited or conflicting | **Concern:** In drinks that also contain vitamin C, small amounts of benzene can form with heat and light; manufacturers have reformulated to limit this. It was also part of the additive mixtures in the 2007 Southampton study. **Who:** Unclear at typical intakes. **Amount:** Yes: benzene formation depends on storage conditions and amounts. | US FDA: Questions and answers on the occurrence of benzene in soft drinks and other beverages; McCann et al. (2007), The Lancet: food additives and hyperactive behaviour in children (the "Southampton study") |
| 9 | E 220 Sulphur dioxide; E 221 Sodium sulphite; E 222 Sodium bisulphite; E 223 Sodium metabisulphite; E 224 Potassium metabisulphite; E 226 Calcium sulphite; E 228 Potassium bisulphite | Established concern under specified conditions / Strong, for the people and amounts named | **Regulators:** Must be declared as an allergen above 10 mg per kg or litre (EU). **Concern:** Can trigger asthma symptoms and other reactions in people sensitive to sulphites. **Who:** People with sulphite sensitivity, often people with asthma. **Amount:** Sensitive people can react to small amounts; others are not affected at permitted levels. | Regulation (EU) No 1169/2011 on food information to consumers |
| 10 | E 249 Potassium nitrite; E 250 Sodium nitrite; E 251 Sodium nitrate; E 252 Potassium nitrate | Established concern under specified conditions; Evidence mixed or limited / Strong, for the people and amounts named | **Concern:** Nitrites and nitrates protect cured meats from the bacteria that cause botulism, but can form nitrosamines. IARC classifies processed meat as carcinogenic to humans (Group 1), mainly for bowel cancer. EFSA (2017) found the permitted additive levels within safe intakes for most people, with a slight exceedance for children who eat a lot of these foods. **Who:** People who eat processed meat regularly; children with high intakes. **Amount:** Yes: IARC estimates bowel-cancer risk rises by about 18% for every 50 g of processed meat eaten daily. | IARC (2015): Q&A on the carcinogenicity of red and processed meat; EFSA (2017): EFSA confirms safe levels for nitrites and nitrates added to food |
| 11 | E 320 Butylated hydroxyanisole (BHA) | Evidence mixed or limited / Limited or conflicting | **Concern:** IARC classifies BHA as possibly carcinogenic (Group 2B), based on animal studies at high doses. EFSA (2011) set an acceptable daily intake and permits it at low levels. **Who:** Unclear at typical intakes. **Amount:** The animal findings were at high doses. | IARC Monographs volume 40 (1986) and Supplement 7 (1987, Group 2B): butylated hydroxyanisole (BHA); EFSA (2011): re-evaluation of butylated hydroxyanisole (BHA, E 320) as a food additive, EFSA Journal 9(10):2392 |
| 12 | E 338 Phosphoric acid; E 339 Sodium phosphates; E 340 Potassium phosphates; E 341 Calcium phosphates; E 343 Magnesium phosphates; E 450 Diphosphates; E 451 Triphosphates; E 452 Polyphosphates | Established concern under specified conditions / Strong, for the people and amounts named | **Concern:** EFSA (2019) set a group acceptable daily intake of 40 mg phosphorus per kg of body weight, which doesn't apply to people with moderate to severe kidney disease. It found that infants, toddlers and children with average intakes, and adolescents with high intakes, may exceed it from all sources. **Who:** People with chronic kidney disease; children with high intakes. **Amount:** Yes: total phosphorus intake from all foods is what matters. | EFSA (2019): EFSA issues new advice on phosphates |
| 13 | E 407 Carrageenan | Evidence mixed or limited / Limited or conflicting | **Concern:** EFSA (2018) kept the acceptable daily intake of 75 mg per kg of body weight but made it temporary because of gaps in the data, and asked for more data, particularly for infants. **Who:** Uncertain; the data gaps concern infants in particular. **Amount:** Assessments are based on intake. | EFSA (2018): Re-evaluation of carrageenan (E 407) and processed Eucheuma seaweed (E 407a) |
| 14 | E 407A Processed Eucheuma seaweed | Evidence mixed or limited / Limited or conflicting | **Concern:** Assessed together with carrageenan: EFSA (2018) made the acceptable daily intake temporary because of gaps in the data. **Who:** Uncertain; the data gaps concern infants in particular. **Amount:** Assessments are based on intake. | EFSA (2018): Re-evaluation of carrageenan (E 407) and processed Eucheuma seaweed (E 407a) |
| 15 | E 433 Polysorbate 80; E 466 Carboxymethyl cellulose | Evidence mixed or limited / Limited or conflicting | **Concern:** Mouse studies found that this emulsifier changed gut bacteria and promoted inflammation. Evidence in people is limited, and regulators still permit it at set levels. **Who:** Unclear; most research is in animals. **Amount:** The mice were given the emulsifier in their drinking water; how that compares with what people eat, and whether the effects occur in people, isn't established. | Chassaing et al. (2015), Nature: dietary emulsifiers and the mouse gut microbiota |
| 16 | E 420 Sorbitol; E 421 Mannitol; E 953 Isomalt; E 965 Maltitol; E 966 Lactitol; E 967 Xylitol | Regulatory warning / Strong, for the people and amounts named | **Regulators:** In the EU, foods with more than 10% added polyols must state "excessive consumption may produce laxative effects". **Concern:** Polyols are only partly absorbed, so larger amounts can cause bloating and diarrhoea. **Who:** Anyone eating large amounts; people with sensitive digestion (such as IBS) may react to less. **Amount:** Yes: effects depend on the amount eaten at once. | Regulation (EU) No 1169/2011 on food information to consumers |
| 17 | E 968 Erythritol | Regulatory warning; Evidence mixed or limited / Limited or conflicting | **Regulators:** In the EU, foods with more than 10% added polyols must state "excessive consumption may produce laxative effects". **Concern:** EFSA (2023) set an acceptable daily intake of 0.5 g per kg of body weight (based on laxative effects). Its estimates of intake exceeded that, even on average for children, though EFSA considered them overestimates. A 2023 study (a cohort plus laboratory experiments) linked higher blood erythritol to cardiovascular events; the cohort part couldn't show cause and effect. **Who:** High consumers; people with sensitive digestion. **Amount:** Yes: effects depend on the amount eaten. | EFSA (2023): Re-evaluation of erythritol (E 968) as a food additive; Witkowski et al. (2023), Nature Medicine 29:710–718: erythritol and cardiovascular event risk (cohort study with laboratory experiments); Regulation (EU) No 1169/2011 on food information to consumers |
| 18 | E 621 Monosodium glutamate (MSG) | Evidence mixed or limited / Limited or conflicting | **Concern:** EFSA (2017) set a group acceptable daily intake of 30 mg per kg of body weight for glutamates. It found intake may exceed it for high consumers in every age group, and may exceed doses linked in human studies to effects such as headache (from about 85 mg per kg of body weight) in some groups. It adds sodium. **Who:** High consumers. **Amount:** Yes: the effects in studies came at high doses; what matters is total intake. | EFSA (2017): re-evaluation of glutamic acid and glutamates (E 620–625) as food additives, EFSA Journal 15(7):4910 |
| 19 | E 924 Potassium bromate | Regulatory warning / Limited or conflicting | **Regulators:** Not authorised as a food additive in the EU; still permitted in bread-making in the US (bromated flour). **Concern:** IARC classifies potassium bromate as possibly carcinogenic (Group 2B), from animal studies. **Who:** Unclear at typical intakes. **Amount:** It's meant to convert during baking, but residues can remain in bread; JECFA withdrew its acceptable level for flour treatment in 1992 for this reason. | Regulation (EC) No 1333/2008 on food additives (EU); US Code of Federal Regulations, 21 CFR 137.155: bromated flour; IARC Monographs volume 73 (1999): potassium bromate (Group 2B); saccharin and its salts (Group 3); JECFA (1992): potassium bromate, acceptable level for flour treatment withdrawn |
| 20 | E 443 Brominated vegetable oil | Regulatory warning / Limited or conflicting | **Regulators:** The US FDA revoked its authorization in 2024; it isn't authorised as a food additive in the EU. **Concern:** The FDA's decision cited animal studies showing effects on the thyroid. **Who:** Unclear at typical intakes. **Amount:** Effects in studies depended on dose. | US FDA (2024): final rule revoking the authorization of brominated vegetable oil in food (Federal Register, July 2024); Regulation (EC) No 1333/2008 on food additives (EU) |
| 21 | E 951 Aspartame | Established concern under specified conditions; Evidence mixed or limited / Strong, for the people and amounts named | **Regulators:** EU labels must state that it contains a source of phenylalanine. **Concern:** People with phenylketonuria (PKU) must limit phenylalanine. In 2023 IARC classed aspartame as possibly carcinogenic (Group 2B, limited evidence), while JECFA kept the acceptable daily intake of 40 mg per kg of body weight. The WHO (2023) advises against relying on non-sugar sweeteners for weight control (a conditional recommendation based on long-term studies); this is about diet patterns, not a finding that it's unsafe. **Who:** People with phenylketonuria (PKU). **Amount:** Yes: WHO estimates a 70 kg adult would need more than about 9–14 cans of diet soft drink a day to exceed the acceptable daily intake. | WHO, IARC and JECFA (2023): Aspartame hazard and risk assessment results released; Regulation (EU) No 1169/2011 on food information to consumers; WHO (2023) guideline on non-sugar sweeteners (summary) |
| 22 | E 952 Cyclamates | Regulatory warning / Assessed by regulators: no concern found at permitted levels | **Regulators:** Not permitted in the US; permitted in the EU with an acceptable daily intake. **Concern:** The WHO (2023) advises against relying on non-sugar sweeteners for weight control (a conditional recommendation based on long-term studies); this is about diet patterns, not a finding that it's unsafe. **Who:** None identified at permitted EU levels. **Amount:** Safety assessments assume intake below the acceptable daily intake. | Regulation (EC) No 1333/2008 on food additives (EU); US FDA (1969–1970): removal of cyclamate from food use; WHO (2023) guideline on non-sugar sweeteners (summary) |

**Method.**

6. The class labels ("Established concern under specified conditions", "Regulatory warning", "Evidence mixed or
   limited", "No established concern at typical permitted uses", "Insufficient information") and the separate
   strength-of-evidence line: are they the right way to say this to a member?
7. The Food IQ rating is experimental and off in production until its method is reviewed (`docs/FOOD_IQ_METHOD.md`).
   That review is separate and also outstanding.
