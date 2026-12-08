/**
 * Ordinary names of today, for telling a person a member names ("my friend Sarah", "Rick Warren") from a subject in the
 * Bible, and for leaving such names alone when spelling is corrected (person-names.ts, spelling.ts). Plain lists of
 * common English-language names and of places and brands, all lower case; nothing here says anything about anyone.
 * The everyday-English word list (data/vocabulary) holds no word that is written with a capital, which is why names,
 * places and brands are listed here.
 */

const list = (...lines: string[]) => new Set(lines.join(" ").split(/\s+/).filter(Boolean));

/**
 * Given names from the Bible that people bear today. After one of these a surname may also be an everyday word
 * ("Paul Crouch", "James Clear"), since the name left in would be read as the person or the book in the Bible.
 */
export const BIBLE_GIVEN_NAMES = list(
  "aaron abigail adam andrew anna benjamin caleb daniel david deborah elijah elizabeth esther eve ezra gabriel hannah",
  "isaac isaiah jacob james jeremiah jesse joanna joel john jonah jonathan joseph joshua josiah jude judith leah levi",
  "luke lydia mark martha mary matthew micah michael miriam naomi nathan nathaniel noah paul peter philip phoebe",
  "priscilla rachel rebecca rebekah reuben ruth samuel sarah seth silas simon solomon stephen susanna thomas timothy",
  "titus zachary",
);

/**
 * Common given names of today, with their short forms. Left out on purpose: names that are everyday words of faith or
 * of the calendar ("Grace", "Faith", "Hope", "Joy", "Will", "Christian", "Angel", "Rich", "May", "Summer"), and names
 * the Bible uses mostly for something else ("Roman", "Saul", "Israel").
 */
export const MODERN_GIVEN_NAMES = list(
  // Men.
  "robert william richard charles christopher anthony donald steven kenneth kevin brian george ronald edward jason",
  "jeffrey jeffery ryan gary nicholas eric larry justin scott brandon gregory alexander frank patrick raymond jack",
  "dennis jerry tyler jose henry douglas kyle ethan walter jeremy keith roger terry gerald harold sean austin carl",
  "arthur lawrence dylan jordan bryan billy joe bruce logan albert willie alan allan juan wayne randy roy vincent",
  "ralph eugene russell bobby louis johnny howard martin craig stanley leonard travis shawn shaun todd rodney curtis",
  "norman allen marvin glenn glen vernon fred frederick clarence ernest francis darrell jerome floyd leo alvin lloyd",
  "derek derrick warren darren gordon dean greg jorge dustin pedro ricky herbert lewis clifford cliff troy calvin",
  "edwin edgar duane dwayne dale brett cory corey lance tony dave mike mikey tim tom tommy bob bobbie rob robbie bill",
  "jim jimmy joey nick rick ben benny benji dan danny don donnie ron ronnie ken kenny ted teddy ed eddie al sam sammy",
  "matt phil pete steve stevie chris andy alex josh zach zack jake max sid stan ray jay lee kirk kurt neil neal nigel",
  "ian colin gavin oliver harry charlie alfie archie freddie oscar hugo felix jasper toby finn liam owen evan ivan",
  "carlos luis miguel antonio francisco manuel javier diego rafael fernando ricardo eduardo sergio marco mario",
  "giovanni luca enzo pierre jacques henri hans klaus karl sven lars erik nils omar ahmed mohammed muhammad ibrahim",
  "yusuf hassan abdul tariq jamal kareem malik darnell tyrone jermaine marcus andre antoine lamar terrell deshawn",
  "devon devin trevor tristan connor conor cody colby colton cooper carter hunter parker tanner chase blake cole drew",
  "grant wade wesley wes brent brad bradley chad shane dwight earl elmer emmett everett forrest garrett gilbert gus",
  "hank harvey herman homer horace hubert irving jared jarrod jeb jed jeff joaquin judd julian julius kelvin kendall",
  "kendrick kent kerry lamont landon leland leon leroy lester lionel lonnie lowell lucas luther lyle mack malcolm",
  "marc marshall marty maurice maxwell melvin merle mickey milton mitch mitchell monte morris murray myron nate ned",
  "nelson noel nolan norris otis otto pablo perry preston quentin quincy ramon randall reggie reginald reid rex",
  "riley roberto roderick rodger roland rolando rory ross ruben rudy rufus russ salvador scotty seamus sebastian",
  "sheldon sherman sidney spencer stefan stephan sterling stewart stuart sylvester taylor terrance terrence theo",
  "theodore thad tobias trent trenton trey tucker ty tyson vance vaughn vern victor vince virgil wallace walt",
  "wendell wilbur wilfred willard willis wilson winston woodrow wyatt xavier zane chuck chip skip erwin alistair dallas",
  "arnold reinhard nicky ravi",
  "alastair martyn oswald dietrich hudson augustine ambrose benedict ignatius abraham gideon enoch samson judah",
  "asher abel ezekiel elisha malachi nehemiah zechariah emmanuel elias eli elliot elliott dominic damian",
  "damien declan desmond dexter donovan duncan edmund ellis fabian fergus fletcher franklin graham grayson griffin",
  "hamish harrison hayden heath hector jace jackson jaden jayden jax jayce jefferson jensen jett jon",
  "jonas kai kaleb kane keegan kellan kian kieran killian knox kobe lachlan lawson lincoln lorenzo louie luis maddox",
  "magnus marlon mateo mathias maximus mekhi miles milo mohamed nash nico nikolai niko nixon orlando paxton",
  "porter prescott ramsey raul rhett rocco rohan ronan rowan ryder ryker santiago sawyer",
  "soren thaddeus tobin tripp tristen ulysses uriel valentino walker waylon weston zander zayden",
  // Women.
  "patricia jennifer linda barbara susan jessica karen lisa nancy betty margaret sandra ashley kimberly emily donna",
  "michelle carol amanda dorothy melissa stephanie sharon laura cynthia kathleen amy angela shirley brenda pamela",
  "emma nicole helen samantha katherine christine debra carolyn janet catherine maria heather diane julie olivia",
  "joyce virginia victoria kelly lauren christina joan evelyn megan andrea cheryl jacqueline gloria teresa theresa",
  "therese ann anne sara madison frances kathryn janice jean alice julia judy sophia denise amber doris marilyn",
  "danielle beverly isabella diana natalie brittany charlotte marie kayla alexis lori beth becky betsy liz lizzie",
  "libby eliza ellie ella eva evie kate katie kathy cathy kat kim kris kristen kristin kristy christy chrissy cindy",
  "connie debbie deb dee dot dottie ginny gina jan jane janie jenna jenny jen jess jessie jill jo joanne jodi jody",
  "josie kay kelli kellie laurie leslie lesley lindsay lindsey liza lois lola lucy lynn lynne maddie maggie mandy",
  "margie marge marcia marsha meg meghan mel mimi mindy missy molly nan nell nikki nora pam patsy patti patty paula",
  "pauline peggy penny polly rita robin roxanne sally sasha shelly sheila sherry sophie stacy stacey steph sue susie",
  "suzanne tammy tara tess tina toni tonya tracy tricia trish trudy val valerie vicki vicky wendy yvonne zoe abby",
  "addison adriana adrienne agnes aileen alana alberta alexa alexandra alicia alison allison alisa alyssa",
  "amelia anastasia angelica angelina anita annette annie antonia ariana arlene ashlee aubrey audrey aurora ava",
  "bailey beatrice belinda bernadette bernice bertha bessie bethany bianca blanche bonnie brandi brandy bridget",
  "brooke caitlin camila camille candace cara carla carmen caroline carrie cassandra cassie cecilia celeste celia",
  "charlene chelsea cherie chloe christa clara claire clare claudia colleen constance cora corrie courtney daisy",
  "dana daphne darla darlene deanna delia della delores dolores dominique dora edith edna eileen elaine eleanor",
  "elena elisa elisabeth elise ellen elsa elsie emilia erica erika erin ernestine estelle ethel eunice evangeline",
  "faye felicia fiona flora florence francesca freda gabriela gabriella gabrielle gail gemma geneva genevieve georgia",
  "geraldine gertrude gillian glenda greta gwen gwendolyn hailey haley harriet hattie hazel heidi helena hilda",
  "hillary hilary holly ida imogen ines inez ingrid irene iris irma isabel isabelle ivy jackie jaclyn jada jade",
  "jaime jamie jana janelle janette janine jasmine jeanette jeanne jeannie jenifer jeri joann joanie jocelyn johanna",
  "jolene joni josephine juanita juliana julianne juliet justine kaitlyn kara karin karla kasey katelyn katharine",
  "kathie katrina kendra kiara kira kirsten krista kristi kristina kristine krystal kylie lacey lana latoya laurel",
  "lea leann leanne leigh lena leona leticia lila lillian lillie lily lina lorena loretta lorna lorraine louisa",
  "louise lucia lucille lucinda lynda lynette mabel mackenzie madeline madelyn mae mallory mara marcella margarita",
  "margo marguerite mariah marian marianne maribel marina marisa marissa marjorie marlene marta maryann maureen",
  "mavis maxine maya meagan melanie melinda mercedes meredith mia michaela michele mildred millie minnie miranda",
  "mona monica monique muriel myra myrtle nadia nadine natalia natasha nellie nettie nichole nina noelle noemi nola",
  "norma octavia olga ophelia paige patrice paulette penelope petra phyllis rae ramona raquel reba regina rena renee",
  "rhonda roberta rochelle rosa rosalie rosalind rosemarie rosemary rosie rowena roxie ruby sabrina sadie savannah",
  "selena selma serena shannon shari shawna sheena shelby sheri sherri sheryl sienna simone sofia sonia sonja sonya",
  "stella susanne suzette sybil sylvia tabitha tamara tami tamika tanya tasha teri terri tessa thelma tiffany trina",
  "trisha ursula valeria vanessa vera verna veronica viola violet vivian wanda whitney wilma winifred winnie yolanda",
  "yvette zelda aaliyah adeline alaina alanna alejandra amara anya arabella aria aspen athena averie avery",
  "ayla bella blair briana brianna brielle brooklyn callie cadence cali carly carolina cecelia charlee charli daniela",
  "delaney delilah eloise ember emery emilie esme everly fatima freya gia giselle gracie hadley harlow harper",
  "hayley isla ivanna jayla jordyn josefina julieta juniper kaia kailey kali kamila kaylee kehlani keira kennedy",
  "kenzie khloe kimber kinsley kyla kyra laila layla leila leilani lexi liliana londyn luna lyla macy madilyn",
  "maeve malia margot mariana maryam mckenna mckenzie mila miley mira nayeli nevaeh noa nova nyla oakley paisley",
  "paola peyton piper presley quinn raelynn reagan reese remi rhea rosalia rylee saoirse scarlett",
  "skye skyler sloane talia tatum teagan thea valentina vivienne willa willow wren ximena yara zara zuri aimee jennie",
  // Short forms and common given names from other languages.
  "pat bart allie gabe lou donny timmy stu barb gene layne aiden darryl velma ali aisha priya raj amit sanjay deepak",
  "kwame chidi ngozi emeka tunde femi hiroshi yuki kenji dmitri svetlana luigi paolo",
);

/**
 * Common English-language surnames, and the surnames of widely read Christian teachers and authors. A listed surname is
 * a surname even when it is also an everyday word or a word of the Bible ("Joseph Prince", "Paula White", "Rob Bell",
 * "Tim Fisher", "Anna Young"), and is never "corrected" when typed without a capital. Left out on purpose: surnames
 * that are words of church life ("Church", "Cross", "Lamb", "Shepherd", "Bishop", "Pope", "Christian", "Love"), plain
 * adjectives and words of time ("Good", "Strong", "Little", "Day", "Weeks", "Winters"), and names of people in the Bible
 * that are surnames too ("Paul", "David", "Daniel", "Joseph", "Simon", "Solomon", "Moses", "Cain").
 */
export const SURNAMES = list(
  "smith johnson williams brown jones garcia miller davis rodriguez martinez hernandez lopez gonzalez wilson anderson",
  "thomas taylor moore jackson martin lee perez thompson white harris sanchez clark ramirez lewis robinson walker",
  "young allen king wright scott torres nguyen hill flores green adams nelson baker hall rivera campbell mitchell",
  "carter roberts gomez phillips evans turner diaz parker cruz edwards collins reyes stewart morris morales murphy",
  "cook rogers gutierrez ortiz morgan cooper peterson bailey reed kelly howard ramos kim cox ward richardson watson",
  "brooks chavez wood james bennett gray grey mendoza ruiz hughes price alvarez castillo sanders patel myers long ross",
  "foster jimenez powell jenkins perry russell sullivan bell coleman butler henderson barnes gonzales fisher vasquez",
  "simmons romero jordan patterson alexander hamilton graham reynolds griffin wallace moreno west cole hayes bryant",
  "herrera gibson ellis tran medina aguilar stevens murray ford castro marshall owens harrison fernandez mcdonald",
  "woods washington kennedy wells vargas henry chen freeman webb tucker guzman burns crawford olson simpson porter",
  "hunter gordon mendez silva shaw snyder mason dixon munoz hunt hicks holmes palmer wagner black robertson boyd rose",
  "stone salazar fox warren mills meyer rice schmidt garza daniels ferguson nichols stephens soto weaver ryan gardner",
  "payne grant dunn kelley spencer hawkins arnold pierce vazquez hansen peters santos hart bradley knight elliott",
  "cunningham duncan armstrong hudson carroll lane riley andrews alvarado ray delgado berry perkins hoffman johnston",
  "matthews pena richards contreras willis carpenter lawrence sandoval guerrero george chapman rios estrada ortega",
  "watkins greene nunez wheeler valdez harper burke larson santiago maldonado morrison franklin carlson austin",
  "dominguez carr lawson jacobs obrien lynch singh vega montgomery oliver jensen harvey williamson gilbert dean sims",
  "espinoza howell wong reid hanson mccoy garrett burton fuller wang weber welch rojas lucas marquez fields park yang",
  "banks padilla walsh bowman schultz luna fowler mejia davidson acosta brewer holland juarez newman pearson curtis",
  "cortez douglas schneider barrett navarro figueroa keller avila wade molina stanley hopkins campos barnett bates",
  "chambers caldwell beck lambert miranda byrd craig ayala lowe frazier powers neal leonard gregory carrillo sutton",
  "fleming rhodes shelton schwartz norris jennings watts duran walters cohen mcdaniel moran parks steele vaughn becker",
  "holt deleon barker terry hale leon benson haynes horton miles lyons pham graves bush thornton wolfe warner cabrera",
  "mckinney mann zimmerman dawson lara fletcher page mccarthy robles cervantes solis erickson reeves chang klein",
  "salinas fuentes baldwin velasquez hardy higgins aguirre lin cummings chandler barber bowen ochoa dennis robbins",
  "liu ramsey francis griffith blair oconnor cardenas pacheco calderon quinn moss swanson chan rivas khan rodgers",
  "serrano fitzgerald rosales stevenson christensen manning gill curry mclaughlin harmon mcgee gross doyle garner",
  "newton burgess reese walton blake trujillo adkins brady goodman webster goodwin fischer huang potter delacruz",
  "montoya todd wu hines mullins castaneda malone cannon tate mack sherman hubbard hodges zhang guerra wolf valencia",
  "saunders franco rowe gallagher farmer hammond hampton townsend ingram gallegos clarke barton schroeder maxwell",
  "waters logan camacho strickland norman colon parsons frank harrington glover osborne buchanan casey floyd patton",
  "ibarra ball tyler suarez bowers orozco salas cobb gibbs andrade bauer conner moody escobar mcguire lloyd mueller",
  "hartman kramer mcbride lindsey velazquez norton mccormick sparks flynn yates hogan marsh macias villanueva zamora",
  "pratt stokes owen ballard lang brock villarreal charles drake barrera patrick pineda burnett mercado santana",
  "shepard bautista shaffer trevino mckenzie hess olsen cochran morton nash wilkins petersen briggs shah roth",
  "nicholson holloway lozano rangel hoover arias mora valenzuela bryan meyers weiss underwood bass greer houston",
  "carson morrow clayton whitaker decker yoder collier zuniga carey wilcox melendez poole roberson larsen conley",
  "davenport copeland massey lam huff rocha cameron jefferson hood monroe anthony pittman huynh randall singleton kirk",
  "combs mathis skinner bradford richard galvan wall boone kirby wilkinson bridges bruce atkinson velez meza roy",
  "vincent york hodge villa abbott allison tapia gates chase sosa sweeney farrell wyatt dalton barron phelps",
  "dickerson heath foley atkins mathews bonilla acevedo benitez zavala hensley glenn cisneros harrell shields rubio",
  "choi huffman boyer garrison arroyo bond kane hancock callahan dillon cline wiggins grimes arellano melton oneill",
  "beltran pitts parrish ponce booth koch ware brennan mcdowell marks cantu humphrey baxter sawyer tanner hutchinson",
  "kaur berg wiley gilmore russo villegas hobbs keith wilkerson ahmed beard mcclain montes mata rosario vang walter",
  "henson oneal mosley mcclure beasley stephenson huerta preston vance barry johns eaton blackwell dyer prince",
  "macdonald guevara stafford hurst woodard cortes shannon kemp nolan mccullough merritt murillo salgado kline",
  "cordova barajas roach rosas jacobson lester knox bullock kerr leach meadows davila orr whitehead pruitt kent",
  "conway mckee barr dejesus marin berger mcintyre blankenship gaines palacios cuevas bartlett durham dorsey mccall",
  "odonnell stein browning lowery sloan mclean hendricks calhoun sexton chung gentry hull duarte ellison nielsen",
  "gillespie buck middleton sellers leblanc esparza hardin bradshaw mcintosh howe livingston morse knapp herman stark",
  "bravo spears corona frederick buckley mcfarland hebert enriquez hickman quintero randolph schaefer walls trejo",
  "reilly pennington conrad giles crosby fitzpatrick donovan mays mahoney valentine raymond medrano hahn mcmillan",
  "bentley peck lucero boyle hanna pace hurley harding mcconnell bernal nava ayers everett ventura avery pugh mayer",
  "bender mcmahon landry sampson magana blackburn dunlap gould duffy vaughan herring mckay espinosa farley bernard",
  "ashley friedman potts truong costa correa blevins nixon clements fry delarosa benton lugo portillo dougherty crane",
  "haley phan villalobos blanchard horne finley quintana lynn esquivel bean dodson mullen xiong hayden cano levy",
  "huber richmond moyer lim frye sheppard mccarty avalos booker waller parra woodward jaramillo krueger rasmussen",
  "brandt peralta donaldson stuart faulkner maynard galindo coffey estes sanford burch maddox oconnell andersen",
  "spence mcpherson schmitt stanton leal cherry compton dudley sierra pollard alfaro hester proctor hinton novak",
  "madden mccann terrell jarvis dickson reyna cantrell mayo hendrix rollins rowland whitney duke odom daugherty",
  "travis tang archer swift crouch camp ham washer winger packer driver piper singer platt wesley calvin luther",
  "lewis tozer spurgeon edwards whitefield kuyper begg",
  // Surnames of widely read Christian teachers and authors, past and present, and a few more that are everyday words.
  "jakes osteen hinn furtick sproul macarthur driscoll dobson swindoll lucado hagee wommack groeschel giglio tebow",
  "bonhoeffer chesterton tolkien wigglesworth zacharias baucham wiersbe ironside ryrie scofield schaeffer geisler",
  "strobel lennox plantinga moreland comer bevere shirer terkeurst voskamp hatmaker tomlin hybels bonnke kuhlman",
  "mcpherson tyndale wycliffe zwingli erasmus aquinas bunyan finney torrey stott grudem mohler dever deyoung",
  "chrysostom athanasius tertullian origen kierkegaard barth dollar brand moon",
);

/**
 * Places, peoples, languages and brands of today that members name. They are known words to the spelling correction
 * ("Canada" is not "Canaan", "Texas" is not "texts") and are no one's given name or surname.
 */
export const PLACES_AND_BRANDS = list(
  // Countries, continents and peoples.
  "america american americans africa african africans asia asian asians europe european europeans australia",
  "australian australians canada canadian canadians mexico mexican mexicans brazil brazilian argentina chile colombia",
  "peru venezuela cuba haiti jamaica england english britain british scotland scottish ireland irish wales welsh",
  "france french germany german germans italy italian italians spain spanish portugal portuguese netherlands dutch",
  "belgium sweden swedish norway norwegian denmark danish finland poland polish russia russian russians ukraine",
  "ukrainian greece turkey turkish china chinese japan japanese korea korean koreans india indian indians pakistan",
  "bangladesh indonesia philippines filipino vietnam vietnamese thailand nigeria nigerian ghana ghanaian kenya kenyan",
  "uganda tanzania zimbabwe zambia rwanda congo sudan somalia morocco algeria iran iranian iraq iraqi afghanistan",
  "palestine palestinian palestinians gaza hamas zealand hawaii hawaiian caribbean latino latina hispanic",
  "romanian bulgarian hungarian czech austrian swiss israeli saudi arabic kurdish armenian serbian croatian albanian",
  "thai taiwanese cuban dominican haitian jamaican colombian peruvian chilean ethiopian somali sudanese moroccan",
  "liberian congolese zimbabwean zambian ugandan tanzanian rwandan egyptian lebanese syrian jordanian",
  // States, provinces and cities.
  "alabama alaska arizona arkansas california colorado connecticut delaware florida georgia idaho illinois indiana",
  "iowa kansas kentucky louisiana maine maryland massachusetts michigan minnesota mississippi missouri montana",
  "nebraska nevada hampshire jersey carolina dakota ohio oklahoma oregon pennsylvania tennessee texas texan utah",
  "vermont virginia washington wisconsin wyoming ontario quebec alberta london paris berlin madrid moscow tokyo",
  "beijing delhi mumbai sydney melbourne toronto vancouver montreal chicago houston dallas austin boston seattle",
  "denver atlanta miami orlando phoenix detroit nashville memphis portland vegas angeles francisco diego brooklyn",
  "manhattan hollywood lagos nairobi johannesburg dublin glasgow manchester liverpool birmingham",
  // Religions and movements the Bible does not name.
  "islam islamic muslim muslims quran koran allah buddha buddhism buddhist buddhists hindu hindus hinduism sikh",
  "mormon mormons mormonism catholic catholics catholicism protestant protestants orthodox baptist baptists methodist",
  "methodists presbyterian presbyterians lutheran lutherans anglican anglicans episcopal episcopalian adventist",
  "adventists amish mennonite mennonites quaker quakers calvinist calvinists calvinism arminian arminians arminianism",
  "wesleyan vatican scientology atheism agnosticism humanism wicca wiccan",
  // Days and months.
  "sunday monday tuesday wednesday thursday friday saturday january february march april june july august september",
  "october november december christmas easter halloween thanksgiving hanukkah ramadan",
  // Brands, apps and things on a screen.
  "google youtube instagram facebook twitter tiktok snapchat whatsapp netflix amazon spotify reddit pinterest",
  "linkedin telegram discord zoom iphone android apple microsoft samsung tesla uber disney marvel pixar nike adidas",
  "peloton fitbit garmin strava crossfit zumba tabata walmart costco starbucks mcdonalds chipotle gatorade pepsi",
  "coke fortnite venmo paypal zelle cashapp robinhood coinbase shopify etsy ebay kroger aldi safeway publix dunkin",
  "wendys dominos kfc popeyes chickfila panera hulu roku xbox playstation nintendo roblox minecraft pokemon fifa",
  "nordictrack bowflex myfitnesspal noom weightwatchers orangetheory planetfitness powerade celsius redbull huel",
  "soylent clif fairlife chobani siri cortana gemini openai bing firefox gmail canva grindr onlyfans pornhub lyft",
  "doordash grubhub instacart airbnb expedia motrin aleve benadryl claritin zyrtec nyquil dayquil mucinex pepto tums",
  "prilosec nexium wegovy mounjaro zepbound ritalin vyvanse lexapro wellbutrin viagra cialis",
);
