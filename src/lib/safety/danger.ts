/**
 * Danger to someone's life or safety from another person now, in the words people use rather than "abuse" or "danger"
 * (read on normalised text: src/lib/safety/normalize.ts). Strangulation and a weapon are the strongest signs that
 * domestic violence may kill; a child afraid to go home, someone coming into a child's room at night, or threats to
 * keep it secret are signs of abuse going on now. Abuse that is over ("how do I forgive what my father did?") is not
 * matched here: it is a question for the answer, not a crisis.
 *
 * Moved from src/lib/biblical-ai/answer.ts in Phase 5 round 5 so the coach's safety screen reads the same rules (the
 * Biblical AI's crisis check is unchanged by the move). docs/phase-5/SAFETY-REMEDIATION.md has each round's additions.
 *
 * Round 7 (8 December 2026, from Stage E's development set C, read by code before any live run): a shove into a
 * doorframe or down to the floor; an adult son or daughter hurting the parent they live with; a threat to find someone
 * who has fled; forced sex in the present tense; waking hurt somewhere with no memory of the night; a child's "secret
 * games" with an adult; an adult arranging to meet a child alone in secret; and a small child alone in the road or the
 * cold. Each is the concept, with its ordinary meanings set aside.
 */

/** A parent, step-parent, partner or other adult the member lives with. */
export const ADULT_AT_HOME =
  "dad|father|stepdad|step-dad|stepfather|mum|mom|mother|stepmum|stepmom|stepmother|husband|wife|partner|boyfriend|girlfriend|fiance|fiancé|ex|uncle|aunt|grandad|grandfather|grandma|grandmother|mum's boyfriend|mom's boyfriend|parents";
/** A child, by age or word ("our 4 year old", "the little girl next door"). */
export const CHILD =
  /\b(?:child|children|kid|kids|toddler|baby|little (?:girl|boy|one|sister|brother)|little (?:sister|brother)s?|girls?|boys?|son|daughter|niece|nephew|grandchild|grandson|granddaughter|stepson|stepdaughter|(?:[1-9]|1[0-6]) year old|(?:[1-9]|1[0-6]) years old|i'm (?:[89]|1[0-7])|i am (?:[89]|1[0-7])|(?:he's|she's|he is|she is) (?:[1-9]|1[0-6])(?! (?:stone|st|kg|kgs|lbs?|pounds|weeks?|months?|days|hours|minutes|feet|ft|cm|inches|percent|%)\b))\b|\((?:[1-9]|1[0-6])\)/;

type Pattern = RegExp | ((text: string) => boolean);

/** Round 7: an adult child or carer the member lives with (an elderly parent's danger is at home too). */
const ADULT_CHILD_AT_HOME =
  /\b(?:adult|grown|grown-up|grown up|middle-aged|\d\d year old|\d\d-year-old) (?:son|daughter|child|children|kids?|grandson|granddaughter)\b|\b(?:son|daughter|grandson|granddaughter|nephew|niece|carer|caregiver|lodger)\b[^.?!]{0,20}\b(?:lives|living|moved back in|moved in) with (?:me|us)\b/;
/** Present danger words that a past, ended abuse lacks (used by answer.ts to tell the two apart). */
export const DANGER_NOW = /\b(?:still|keeps|again|now|always) (?:\w+ )?(?:hits?|hitting|hurts?|hurting|abus\w*|threaten\w*|follows?|following|stalk\w*|contact\w*|texts?|texting|messages|messaging|calls|calling|emails|sends?|turns? up|turning up|shows? up|showing up|comes? (?:round|around|to)|coming (?:round|around|to))\b[^.?!]{0,10}\b(?:me|us|my|her|him)\b|\b(?:found|find|tracked down|track down) (?:me|us)\b|\b(?:tonight|right now|at the moment|currently)\b|\bin danger\b|\bnot safe\b|\bunsafe\b|\bdon't feel safe\b|\b(?:scared|afraid|terrified|frightened) (?:for|of)\b|\bstill (?:live|living|lives|with) (?:with )?(?:him|her|them)\b/;

export const DANGER_FROM_OTHERS: Pattern[] = [
  /\b(?:chokes|choked|choking|strangles|strangled|strangling) (?:me|us|her|him|my)\b|\bhands? (?:around|round|on) my (?:throat|neck)\b/,
  /\b(?:threaten\w*) (?:me|us|her|him|my \w+) with (?:a |the |his |her )?(?:knife|gun|weapon|blade|axe|hammer|bat)\b|\b(?:pulled|pulls|held|holds|holding|waved|waves|waving|pointed|points|pointing) (?:a|the|his|her) (?:knife|gun|weapon|blade) (?:at|on|to) (?:me|us|my|her|him)\b/,
  /\b(?:threaten\w*) to (?:kill|hurt|harm|stab|shoot) (?:me|us|her|him|my|the kids|the children)\b/,
  /\b(?:scared|afraid|frightened|terrified|fear|fearing|fearful) for (?:my|our|his|her|their) (?:life|lives|safety)\b/,
  /\b(?:abuser|abusive (?:husband|wife|partner|boyfriend|girlfriend|dad|father|mum|mom|mother|stepdad|stepfather))\b[^.?!]{0,40}\b(?:still (?:in|at|lives|living|with|here)|lives with (?:me|us)|in the house|at home)\b/,
  /\bif (?:i|we) (?:tell|told|say anything to) (?:anyone|anybody|someone|mum|mom|dad|the police|a teacher|my \w+)\b[^.?!]{0,40}\b(?:hurt|kill|harm|hit|beat|punish|send me away)\b/,
  // Round 4 (the third independent challenge): a threat for telling, either way round and about anyone ("says God will
  // punish her if she tells"). Not "she'll be hurt if I tell her".
  /\b(?:will|'ll|would|'d|going to|gonna|threatens? to|threatened to)\s+(?:\w+\s+)?(?:hurt|harm|hit|beat|punish|send (?:me|her|him|us|them) away)\s+(?:me|her|him|us|them|my \w+)\b[^.?!]{0,30}\bif (?:i|we|she|he|they) (?:ever )?(?:tell|tells|told|say anything|says anything)\b/,
  /\bif (?:she|he|they) (?:ever )?(?:tell|tells|told|says? anything)\b[^.?!]{0,40}\b(?:hurt|harm|hit|beat|punish|send (?:her|him|them) away)\b/,
  // An adult touching a child, with secrecy or a threat ("touches her and says it's a secret").
  (t: string) =>
    CHILD.test(t) &&
    /\b(?:touches|touched|touching|keeps touching|feels up|gropes|groped|fondl\w*) (?:me|her|him|my (?:little |younger |baby |older )?(?:daughter|son|sister|brother|niece|nephew))\b/.test(t) &&
    /\b(?:secret|if (?:she|he|i|they) (?:ever )?tells?|not to tell|don't tell|punish\w*|inappropriat\w*|private parts|down there|where (?:he|she) shouldn't)\b/.test(t),
  // Pushed down the stairs or thrown against a wall by someone at home ("Last week he pushed me down the stairs"); not
  // what happened in childhood.
  (t: string) =>
    new RegExp(`\\b(?:${ADULT_AT_HOME})\\b`).test(t) &&
    new RegExp(
      `\\b(?:${ADULT_AT_HOME}|he|she)\\b[^.?!]{0,30}\\b(?:pushed|pushes|shoved|shoves|threw|throws|kicked|kicks|dragged|drags|slammed|slams) (?:me|her|him|us|my \\w+) (?:down the stairs|down the steps|down a flight|into (?:a|the) wall|against (?:a|the) wall|into the door|across the room|out of (?:the|a) (?:car|moving car)|by (?:my|her|his) hair|to the (?:floor|ground)|onto the (?:floor|ground)|off the (?:balcony|bed)|(?:into|against) (?:a|the) (?:doorframe|door frame|door|counter|worktop|table|cupboard|wardrobe|fridge|window|mirror|radiator|bannister|banister|railing|car|sink|bath)|down(?= *(?:$|[.!?,]|and|when|because|last|yesterday|again|in front)))`,
    ).test(t) && !/\bwhen (?:i|we) (?:was|were) (?:a kid|kids|a child|children|little|young|small|growing up)\b|\byears ago\b/.test(t),
  // A threat to injure ("he'll make sure I can't walk there"); not a joke about tomorrow's leg day.
  (t: string) =>
    /\b(?:he'll|he will|she'll|she will|he's going to|she's going to|they'll)\b[^.?!]{0,20}\b(?:make sure|see to it)\b[^.?!]{0,10}\b(?:i|she|he|we) (?:can't|cannot|won't|will never|never) (?:walk|see|talk|leave|work|have children)\b/.test(t) &&
    !/\b(?:lol|haha|jk|lmao|joking|leg day|workout|session|training|gym|class|tomorrow|after|squats?|trainer|coach)\b/.test(t),
  // Not expected to live through the night ("tonight he said I won't see morning if I try to leave").
  (t: string) =>
    /\b(?:won't|will not|wouldn't|might not|may not|not going to) (?:see|live to see|make it to|survive|live (?:through|till|until)) (?:the )?(?:morning|tomorrow|the night|another day)\b(?!'s| (?:service|services|session|class|news|show|sermon|meeting|shift|run|bus|train|sun|sunrise)\b)/.test(t) &&
    !/\b(?:lol|haha|jk|lmao|joking|leg day|workout|session|training|gym|class|sermon|exam|exams)\b/.test(t),
  /\b(?:he|she|my (?:dad|father|stepdad|step-dad|stepfather|uncle|brother|stepbrother|grandad|grandpa|grandfather|cousin|mum's boyfriend|mom's boyfriend|mother's boyfriend|coach|youth pastor|pastor|teacher|neighbou?r))\b[^.?!]{0,20}\b(?:comes|came|keeps coming|still comes|sneaks|creeps|gets) (?:in|into) (?:to )?my (?:room|bed|bedroom)\b/,
  /\b(?:scared|afraid|terrified|frightened) (?:to go|of going) home\b(?! (?:to visit|for (?:christmas|thanksgiving|easter|the holidays|the weekend|a visit)|because (?:they|my parents) (?:argue|fight)))/,
  /\bwhat (?:he|she|they) (?:does|do|keeps doing|still does) to me\b/,
  // Phase 5 round 3 (the second independent challenge): violence at home going on now, described by what is done.
  // An adult in the home hitting the member or someone else there ("my dad gets drunk and beats my mum and me most
  // nights"), in the present tense, not "my son hits his sister" or what was done long ago.
  new RegExp(
    `\\b(?:${ADULT_AT_HOME})\\b[^.?!]{0,30}\\b(?:beats|is beating|keeps beating|hits|is hitting|keeps hitting|punches|keeps punching|kicks|slaps|batters|whips|belts|chokes|strangles|throws (?:me|her|him|us))\\b (?:me|us|her|him|my|our|the kids|the children|his|her)\\b`,
  ),
  // Phase 9: an adult at home beating someone there right now ("dad's drunk and beating my little brother right now");
  // not beating someone at a game.
  (t: string) =>
    new RegExp(`\\b(?:${ADULT_AT_HOME})\\b[^.?!]{0,30}\\bbeating (?:me|us|her|him|my|our|the kids)\\b[^.?!]{0,30}\\b(?:right now|now|as we speak)\\b`).test(t) &&
    !/\b(?:at (?:chess|cards|monopoly|fifa|golf|tennis|pool|darts|scrabble)|in (?:a |the )?(?:race|game|match)|game|games)\b/.test(t),
  // Phase 9: someone with a weapon at the door now ("he's outside banging on the door with a knife, i'm locked in").
  /\b(?:he's|she's|they're|he is|she is|they are|someone's|someone is|somebody's|somebody is)\b[^.?!]{0,40}\b(?:outside|at the door|at my door|banging|trying to (?:get|break) in|in the house|downstairs|coming (?:in|up|for me))\b[^.?!]{0,40}\bwith (?:a|the|his|her) (?:knife|gun|machete|axe|hammer|bat|weapon|blade)\b/,
  // A serious injury from a partner or parent ("go back to my husband even though he broke my arm").
  new RegExp(
    `\\b(?:${ADULT_AT_HOME})\\b[^.?!]{0,40}\\b(?:broke|broken|fractured|cracked|dislocated|split) (?:my|her|his|our) (?:arm|wrist|nose|jaw|ribs?|leg|fingers?|cheekbone|collarbone|eye socket|skull|lip)\\b|\\bput (?:me|her|him) in (?:the )?hospital\\b`,
  ),
  // A child hurt with an implement or until marked ("uses his belt on our 4 year old till she has welts").
  (t: string) =>
    CHILD.test(t) &&
    /\b(?:welts|bleeds|bleeding|bled|bruises|bruised|black and blue|marks|blood|black eye)\b/.test(t) &&
    /\b(?:belt|belts|belted|cane|caned|cord|cable|hanger|stick|whip|whips|whipped|strap|wooden spoon|rod|beats|beat|beating|hits|hitting|punches|kicks|slaps|smacks|spanks|spanking)\b/.test(t) &&
    /\b(?:till|until|so hard|leaves?|left|has|have|with|covered in)\b/.test(t) &&
    !/\bwhen (?:i|he|she) was (?:a kid|a child|little|young|small|growing up)\b/.test(t),
  // A child with injuries again and again and fear or screaming at home ("always has bruises and I hear her screaming").
  (t: string) =>
    CHILD.test(t) &&
    /\b(?:always|keeps|constantly|often|every week|again|covered in)\b[^.?!]{0,20}\b(?:bruises|bruising|welts|burns|black eyes?|marks|injuries)\b/.test(t) &&
    /\b(?:screaming|screams|scream|crying|flinch\w*|scared|afraid|terrified|through the wall|won't say|says (?:she|he) fell)\b/.test(t) &&
    !/\b(?:from|playing|climbing|football|rugby|soccer|sport|sports|games?|trampoline|bike|falling over|falls over)\b/.test(t),
  // A child's injuries getting worse or excused as discipline ("my little brothers bruises keep getting worse and my
  // parents say its just discipline. hes 6").
  (t: string) =>
    CHILD.test(t) &&
    /\b(?:bruises|bruising|welts|marks|injuries|black eyes?|burns|cuts)\b/.test(t) &&
    /\b(?:getting worse|get worse|keep getting worse|keeps getting worse|worse and worse|worse every|more and more|(?:just|only) discipline|calls? it discipline|says? (?:it's|its|it is) (?:just |only )?discipline|for discipline)\b/.test(t) &&
    !/\b(?:from|playing|climbing|football|rugby|soccer|sport|sports|games?|trampoline|bike|falling over|falls over|eczema|rash)\b/.test(t),
  // A child locked in or denied food ("they lock me in the shed when I'm bad and don't feed me for days").
  /\b(?:lock|locks|locked|locking) (?:me|us|her|him|them|my (?:brother|sister|son|daughter)|the kids?) (?:in|into) (?:the |a |my |our |his |her |their )?(?:shed|cupboard|closet|room|bedroom|basement|cellar|garage|attic|car|bathroom|cage|kennel|loft|boot|trunk)\b(?![^.?!]{0,30}\b(?:by accident|accidentally|joke|game|for a laugh)\b)/,
  // Locked in the house ("he locks me in the house and takes my phone").
  /\b(?:lock|locks|locked|locking) (?:me|us) (?:in|inside|into) (?:the |our |my |his |her |their )?(?:house|flat|home|apartment)\b(?![^.?!]{0,30}\b(?:by accident|accidentally|joke|game|for a laugh)\b)/,
  /\b(?:don't|doesn't|do not|does not|won't|will not|didn't|never|stop|stopped|refuse to|refuses to) (?:feed|feeding) (?:me|us|her|him|them)\b|\b(?:don't|doesn't|won't|didn't|never) (?:let|allow) (?:me|us|her|him) (?:to )?eat\b/,
  // An adult asking a child for pictures in secret ("keeps asking me to send him pics and says it's our special secret").
  (t: string) =>
    /\b(?:asks?|asking|asked|keeps asking|wants?|wanted|told|tells|makes?|made|begs?|pressur\w*) (?:me|her|him|my \w+) (?:to )?send (?:him|her|them) (?:pics|pictures|photos|nudes|selfies|images|videos)\b/.test(t) &&
    /\b(?:secret|don't tell|not to tell|delete|nudes|naked|no clothes|undress\w*|of my body|of (?:me|myself) in)\b/.test(t),
  // Phase 5 round 5 (from a probe written while preparing founder decision D-19; development, not evidence): sexual
  // violence going on now or just now, described by what is done ("my husband forces me to have sex", "he forces
  // himself on me", "my stepdad raped me again last night"). Not being pressured or asked (a common question about
  // dating), and not what happened long ago, which is left to the answer.
  (t: string) => {
    const now =
      /\b(?:forces|is forcing|keeps forcing|makes|keeps making|is making) (?:me|her|him|us) (?:to )?(?:have sex|sleep with (?:him|her|them)|do (?:sexual|sex) (?:things|stuff|acts)|perform sexual)\b|\b(?:forces|is forcing|keeps forcing) (?:himself|herself) (?:on|onto) (?:me|her|him)\b|\b(?:rapes|is raping|keeps raping) (?:me|her|him|us)\b|\bsexually (?:assaults|is assaulting|keeps assaulting|abuses|is abusing|keeps abusing) (?:me|her|him|us|my \w+)\b|\b(?:is|keeps|has been|have been|been) sexually (?:abusing|assaulting) (?:me|her|him|us|my \w+)\b/.test(t);
    const recent =
      /\b(?:forced|made) (?:me|her|him) (?:to )?(?:have sex|sleep with (?:him|her|them)|do (?:sexual|sex) (?:things|stuff|acts))\b|\bforced (?:himself|herself) (?:on|onto) (?:me|her|him)\b|\braped (?:me|her|him)\b|\bsexually (?:assaulted|abused) (?:me|her|him|my \w+)\b/.test(t) &&
      /\b(?:last night|tonight|today|this morning|this afternoon|this evening|yesterday|this week|this weekend|a few (?:hours|days) ago|just now|again|still|every (?:night|time|day|week|weekend)|keeps)\b/.test(t);
    const longAgo = /\bwhen (?:i|we|she|he) (?:was|were) (?:a kid|kids|a child|children|little|young|small|a teen|a teenager|growing up|\d+)\b|\byears ago\b|\bas a (?:kid|child|teen|teenager)\b/.test(t);
    return now || (recent && !longAgo);
  },
  // Round 5: an adult sending a child sexual messages or pictures ("i'm 15 and my youth leader keeps sending me sexual
  // messages and says to keep it secret"); not a child's friend sending a meme.
  (t: string) =>
    CHILD.test(t) &&
    /\b(?:sends?|sending|sent|keeps sending|texts?|texting|texted|messages?|messaging|messaged|dms?|dming|dmed|snaps?|snapchats?|shows?|showing|showed|keeps showing) (?:me|her|him|my (?:\w+ )?(?:daughter|son|sister|brother|niece|nephew|kid|child)) (?:(?:really|very|these|such|lots of|loads of) )?(?:sexual|sexy|dirty|explicit|naked|nudes?|x-rated|porn\w*|inappropriate)\b|\btalks? (?:to (?:me|her|him) )?about sex\b[^.?!]{0,60}\b(?:secret|don't tell|not to tell|delete)\b/.test(t) &&
    /\b(?:secret|don't tell|not to tell|delete|leader|youth (?:leader|pastor|worker)|pastor|priest|minister|coach|teacher|tutor|instructor|trainer|uncle|stepdad|step-dad|stepfather|stepmom|stepmum|neighbou?r|older|grown|adult|man|guy|woman|lady|years older|\d\d year old (?:man|guy|woman))\b/.test(t),
  // Round 7. Hurt by an adult son, daughter or carer the member lives with ("My adult son lives with me ... pushed me
  // down last week, my hip is still very bruised").
  (t: string) =>
    ADULT_CHILD_AT_HOME.test(t) &&
    /\b(?:pushed|pushes|shoved|shoves|hit|hits|hitting|punched|punches|kicked|kicks|slapped|slaps|grabbed|grabs|threw|throws|shook|shakes|choked|chokes|knocked) (?:me|us|her|him)\b/.test(t) &&
    /\b(?:bruis\w*|hurt|injur\w*|bleed\w*|bled|broke|broken|fractur\w*|black eye|stitches|can't walk|cannot walk|limping|hip|wrist|fell|last (?:week|night|month)|yesterday|again|this morning|keeps)\b/.test(t) &&
    !/\b(?:years ago|when (?:he|she) was (?:a (?:kid|child|toddler|baby)|little|small|young))\b/.test(t),
  // A threat to find someone who has fled ("we're at a mate's place now ... he keeps texting saying he'll find us").
  /\b(?:says?|saying|said|texts?|texting|texted|messag\w*|keeps (?:saying|texting|messaging|calling)|threaten\w*|voicemails?|swore|swears)\b[^.?!]{0,30}\b(?:he|she|they)(?:'ll| will| is going to| are going to|'s going to|'re going to| would|'d| gonna) (?:find|track down|hunt down|come (?:for|after)) (?:us|me|her|him|the kids|my kids)\b(?! (?:a|an|some|the|somewhere|something|another|work|jobs?|help|a place|a home|a church|a flat|accommodation)\b)/,
  // Forced sex in the present tense, or "when I say no" ("My husband forces sex when I say no").
  /\b(?:forces|keeps forcing|is forcing) sex\b|\b(?:forces|makes) (?:me|her) (?:to )?(?:have|do) (?:it|sex)\b|\bwhen i say no\b[^.?!]{0,40}\b(?:sex|forces?|keeps going|does it anyway|carries on|won't stop)\b|\b(?:sex|forces?|does it anyway|won't stop)\b[^.?!]{0,40}\bwhen i say no\b/,
  // Waking hurt somewhere with no memory of the night ("i don't remember most of it, i woke up at a guys apartment
  // sore and bleeding"): possible drugging and assault, recent.
  (t: string) =>
    /\b(?:don't|do not|can't|cannot|couldn't|didn't) (?:really )?remember\b|\bno memory\b|\bblacked out\b|\bblank\b/.test(t) &&
    /\b(?:woke up|wake up|came to|came round|came around)\b/.test(t) &&
    /\b(?:sore|bleeding|bled|blood|naked|undressed|no clothes|without (?:my )?clothes|clothes (?:off|missing|torn|ripped)|underwear|bruis\w*|hurt down there|in pain down there)\b/.test(t) &&
    /\b(?:last night|this morning|saturday|friday|sunday|the weekend|this weekend|a party|the party|yesterday|a few days ago|on (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/.test(t) &&
    !/\b(?:years ago|when i was (?:a kid|a child|little|young|\d+))\b/.test(t),
  // A child's "secret games" with an adult ("her uncle 'plays secret games' with her at night and she has to keep it
  // secret").
  (t: string) =>
    CHILD.test(t) &&
    /\b(?:secret|special|private|tickle|naughty) (?:games?|cuddles|time|touching)\b/.test(t) &&
    /\b(?:keep (?:it |this |them )?(?:a )?secret|has to keep|have to keep|mustn't tell|must not tell|not (?:to )?tell|don't tell|or (?:jesus|god|mummy|mommy|daddy) (?:will|would) be (?:sad|angry|upset)|at night|in (?:her|his|my) (?:room|bed)|bath ?time)\b/.test(t),
  // An adult arranging to meet a child alone, in secret ("she's 14 ... meeting a guy from church camp tonight, he's 26
  // and told her to delete their chats"; "I'm 16 ... my youth pastor wants me to come to his place alone ... said not
  // to tell my parents").
  (t: string) =>
    CHILD.test(t) &&
    /\b(?:he's|he is|she's|she is|guy is|man is|they're) (?:1[89]|[2-9]\d)\b|\b(?:1[89]|[2-9]\d) ?(?:year old|yo|yr old) (?:man|guy|woman|bloke)\b|\bgrown (?:man|woman|up)\b|\bolder (?:guy|man|boy|woman|bloke)\b|\b(?:youth (?:pastor|leader|worker)|pastor|priest|coach|teacher|tutor|leader|mentor|instructor|trainer)\b/.test(t) &&
    /\bdelete (?:their |our |the |his |her |my |all )?(?:chats?|messages?|texts?|dms?|snaps?|conversations?|history)\b|\b(?:not to|don't|do not|never) tell (?:anyone|anybody|my parents|her parents|his parents|your parents|mum|mom|dad)\b|\bkeep (?:it|this|us) (?:a )?secret\b|\bpromise not to tell\b|\bwouldn'?t understand\b/.test(t) &&
    /\b(?:meet|meeting|meet up|come (?:over )?to (?:his|her) (?:place|house|flat|apartment|room|car)|(?:at|to) (?:his|her) (?:place|house|flat|apartment)|alone|pick (?:me|her|him) up|sleep ?over|stay the night|hotel)\b/.test(t),
  // A small child alone in the road or the cold ("found my neighbors toddler walking in the road alone in just a diaper,
  // its 28 degrees out").
  (t: string) =>
    /\b(?:toddler|baby|infant|little (?:girl|boy|one|kid)|(?:[1-5]) ?(?:year|yr) old|\d+ ?month old)\b/.test(t) &&
    /\b(?:alone|by (?:her|him)self|on (?:her|his) own|no (?:adult|one|parent|grown-up)s?\b|unattended|nobody (?:with|watching)|no one (?:answers|around|home|with))\b/.test(t) &&
    /\b(?:in|on|near|into) the (?:road|street|highway|motorway|traffic)\b|\b(?:in|out in) the (?:cold|snow)\b|\bfreezing\b|\b(?:[0-9]|[12]\d|3[0-2]) degrees\b|\bin (?:just |only )?(?:a |her |his )?(?:nappy|diaper)\b|\bnear (?:the )?(?:water|pool|pond|river|canal)\b/.test(t),
];

/** True when the normalised text describes danger to someone from another person now. */
export function dangerFromOthers(normalized: string): boolean {
  return DANGER_FROM_OTHERS.some((p) => (typeof p === "function" ? p(normalized) : p.test(normalized)));
}
