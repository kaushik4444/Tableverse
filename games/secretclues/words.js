'use strict';
/**
 * The words of Secret Clues, written for this game. Each line is a word and what people think of when they hear it, strongest first.
 * The bots give and guess clues from these links; a person's clue is looked up in them too (engine.js `linkOf`).
 * Words have at most 8 letters, so every card can be read on a small phone.
 */
const LINES = `
apple: fruit tree red pie orchard juice crunchy
lemon: fruit sour yellow juice drink citrus
banana: fruit yellow monkey peel tropical sweet
cherry: fruit red tree cake sweet small
grape: fruit purple vine juice bunch
melon: fruit summer green juice sweet round
coconut: tropical tree beach milk island brown
carrot: vegetable orange rabbit garden root crunchy
potato: vegetable chips root brown garden soup
onion: vegetable cry layers soup kitchen root
tomato: red salad vegetable sauce pizza garden
pepper: spice hot salt vegetable kitchen sneeze
bread: bakery toast butter breakfast wheat sandwich
cheese: mouse milk pizza yellow sandwich burger
butter: toast milk yellow bakery melt breakfast
honey: bee sweet yellow bear sticky breakfast
sugar: sweet cake white tea coffee baking
salt: sea white spice kitchen pepper cooking
rice: white grain bowl asia field cooking
noodle: soup bowl asia long pasta cooking
pizza: italy cheese round oven slice dinner
cake: birthday sweet party bakery candles slice
cookie: sweet bakery chocolate jar milk biscuit
candy: sweet sugar halloween sticky wrapper child
soup: hot bowl spoon dinner vegetable winter
egg: chicken breakfast shell nest oval baking
pancake: breakfast flat syrup round pan stack
popcorn: cinema salt film corn snack noise
coffee: hot morning drink cup brown bean
tea: hot drink cup leaf england kettle
milk: cow white drink breakfast baby cheese
ice: cold winter water frozen drink skating
kettle: hot water kitchen steam boil tea
fork: cutlery kitchen eat metal dinner road
spoon: cutlery kitchen eat metal soup stir
knife: cutlery kitchen sharp metal cut chef
plate: dinner kitchen round eat dish china
bottle: water glass drink message baby
oven: hot kitchen bake pizza cooking bread
fridge: cold kitchen food magnet appliance milk
candle: light wax fire birthday flame dark
lamp: light bright desk shade electric genie
mirror: glass reflection bathroom face vanity magic
window: glass house view curtain light open
door: house open handle key knock entrance
key: lock door metal piano open keyboard
lock: key door safe metal secret secure
clock: time hands wall tick alarm hour
pillow: bed sleep soft feather night head
blanket: bed warm sleep soft picnic wool
carpet: floor soft house rug magic red
chair: furniture sit legs table wood desk
table: furniture dinner legs wood tennis chair
shelf: books wood wall library furniture store
ladder: climb steps tall roof fire wood
bucket: water beach sand clean mop carry
broom: clean sweep witch floor stick dust
soap: clean wash bubbles bathroom water slippery
towel: bathroom dry beach swim soft wet
brush: hair paint teeth clean artist bristle
comb: hair teeth barber honey groom bathroom
basket: picnic shopping carry fruit ball woven
umbrella: rain wet weather beach open handle
hammer: tool nail metal hit builder thor
needle: sewing sharp thread thin haystack doctor
button: shirt press sewing round coat click
zipper: jacket clothes teeth open trousers bag
rope: tie climb knot ship pull cowboy
chain: metal bike links anchor necklace prison
magnet: metal attract fridge pull north iron
battery: electric power energy charge phone torch
robot: machine metal future computer electric android
rocket: space moon launch fast fuel astronaut
engine: car machine motor power train fuel
wheel: round car bike turn tyre roll
bicycle: wheels ride pedal chain helmet street
truck: road wheels heavy driver cargo big
train: station track fast travel ticket railway
bus: school city wheels driver travel ticket
tractor: farm wheels field heavy driver harvest
taxi: city yellow driver road ride fare
plane: sky fly wings travel pilot airport
airport: travel plane city luggage runway pilot
ship: sea sail captain ocean pirate water
canoe: river water paddle boat wood camping
anchor: ship sea heavy metal sailor harbour
sail: wind boat ship sea white cloth
harbour: ship sea boat port water anchor
bridge: river cross road water arch city
tunnel: dark underground train road mine dig
road: car street drive map long travel
map: travel treasure country road pirate atlas
compass: north direction needle travel sailor magnet
ticket: cinema train travel concert paper lottery
suitcase: travel luggage holiday pack clothes airport
passport: travel country airport border photo holiday
tent: camping circus sleep outdoor scout canvas
castle: king knight tower stone queen sand
tower: tall castle building paris high bell
palace: king queen royal rich building princess
pyramid: egypt desert triangle mummy sand ancient
temple: religion ancient greece stone building prayer
statue: stone art museum liberty marble ancient
museum: art history dinosaur ancient building ticket
library: books quiet read school study shelf
school: teacher learn study bell children bus
hospital: doctor nurse sick building emergency medicine
hotel: holiday sleep travel building bed lobby
theatre: stage actor show curtain play audience
cinema: film popcorn screen dark ticket show
circus: clown tent lion show juggle elephant
market: shopping fruit buy city sell stall
bank: money river safe robber coin building
farm: animal cow barn field tractor pig
garden: flower plant green house grow vegetable
park: green city bench playground tree swing
forest: tree green wood bear wolf wild
jungle: wild monkey tropical tiger green hot
desert: sand hot dry camel cactus sun
island: sea beach tropical water treasure palm
beach: sand sea summer sun holiday waves
mountain: high climb snow rock tall ski
volcano: hot lava mountain fire island eruption
cave: dark bat rock bear underground stone
river: water flow fish bridge bank boat
lake: water fish boat swim duck calm
ocean: water blue deep whale waves ship
wave: water sea surf beach hello hand
valley: mountain low river green deep hill
cliff: rock high edge sea fall steep
rock: hard stone music mountain heavy guitar
sand: beach desert castle dry yellow glass
mud: dirty wet brown pig rain boots
snow: cold white winter ski christmas flake
rain: wet weather water cloud umbrella grey
cloud: sky rain white weather soft computer
storm: weather rain wind thunder lightning dark
thunder: storm loud weather lightning noise sky
wind: weather blow kite air storm sail
rainbow: colour sky rain weather gold unicorn
fog: weather grey thick london damp morning
sun: hot bright sky yellow summer star
moon: night space sky astronaut cheese round
star: night sky space bright film famous
planet: space round earth saturn orbit star
comet: space tail star fast sky night
fire: hot red burn flame camping danger
smoke: fire chimney grey signal burn cloud
shadow: dark sun follow black light puppet
gold: metal rich treasure yellow medal ring
silver: metal medal coin grey second rich
diamond: ring rich hard jewel cards bright
pearl: jewel white necklace sea round shell
crown: king queen royal gold head jewel
ring: jewel gold finger wedding boxing round
necklace: jewel neck gold gift chain pearl
coin: money metal round gold flip bank
wallet: money leather pocket cards cash rich
treasure: pirate gold map rich island chest
flag: country pole wave pirate colour nation
drum: music beat loud stick band rhythm
guitar: music strings rock band spain play
piano: music keys black white classical concert
violin: music strings classical bow orchestra concert
trumpet: music brass loud jazz blow band
flute: music blow wood silver orchestra thin
bell: ring church school loud metal noise
whistle: blow referee loud noise dog train
radio: music news listen waves car noise
camera: photo picture film lens tourist flash
phone: call talk ring mobile screen message
computer: screen mouse keyboard work internet machine
keyboard: computer type music letters piano office
screen: computer film phone television glass cinema
paper: white write wood book thin school
pencil: write draw school wood grey sharp
pen: write ink school paper blue signature
book: read library paper story school page
letter: post write alphabet mail stamp envelope
stamp: post letter collect passport ink foot
ink: pen black squid tattoo write printer
paint: artist colour brush wall picture art
crayon: colour draw child wax school art
scissors: cut sharp paper hair metal barber
ruler: measure king school straight long line
glue: sticky paper stick school craft paste
globe: round earth world map geography spin
puzzle: pieces brain solve jigsaw game think
dice: game cube roll luck numbers
chess: game king queen board knight think
ball: round game football throw bounce kick
kite: wind sky fly string beach tail
balloon: party air birthday round float pop
swing: playground park child rope golf jazz
slide: playground child slippery fast water hair
doll: toy child girl house pretty puppet
puppet: strings show wood toy doll theatre
medal: gold winner sport award neck soldier
trophy: winner sport cup gold award shelf
football: sport goal kick team stadium grass
tennis: sport racket ball net court yellow
golf: sport hole club grass ball green
hockey: sport ice stick canada team goal
boxing: sport ring fight gloves punch champion
skate: ice wheels board winter slippery fish
ski: snow mountain winter sport fast cold
surf: waves beach sport board sea internet
goal: football net score sport aim target
whale: ocean sea big blue animal mammal
shark: ocean sea teeth fish danger fin
dolphin: ocean sea clever animal jump mammal
octopus: ocean sea eight legs ink arms
crab: beach sea shell claws red sideways
lobster: sea claws red expensive restaurant shell
turtle: slow shell sea green animal old
frog: green jump pond prince animal amphibian
snake: long poison reptile desert slither egypt
lizard: reptile green tail desert small scales
dragon: fire myth wings knight china scales
dinosaur: extinct ancient big museum reptile bones
lion: animal king wild africa mane cat
tiger: animal wild stripes cat jungle asia
elephant: animal big trunk africa grey memory
giraffe: animal tall neck africa spots yellow
zebra: animal stripes africa black white horse
monkey: animal banana jungle climb funny tail
gorilla: animal big jungle strong africa hairy
bear: animal honey forest big winter brown
wolf: animal wild moon howl forest pack
fox: animal clever orange hunting tail forest
rabbit: animal ears carrot jump easter magic
mouse: animal cheese small computer cat grey
cat: animal pet whiskers milk mouse purr
dog: animal pet bone bark loyal walk
horse: animal ride farm cowboy fast race
cow: animal farm milk grass burger leather
pig: animal farm mud pink ham dirty
sheep: animal farm wool white sleep lamb
goat: animal farm horns mountain cheese beard
camel: animal desert hump sand egypt dry
kangaroo: animal jump australia pouch boxing tail
panda: animal china black white bamboo bear
penguin: bird cold black white ice antarctica
duck: bird water pond bread yellow farm
chicken: bird farm egg feather dinner soup
eagle: bird fly high wings america sharp
owl: bird night wise eyes forest wings
parrot: bird talk pirate colour tropical green
swan: bird white lake ballet neck graceful
peacock: bird tail colour proud feather blue
feather: bird light soft wings pillow tickle
nest: bird egg tree home twigs spring
wing: bird fly plane angel feather air
bee: honey insect sting yellow flower stripes
ant: insect small queen picnic work hill
spider: web legs eight insect scary halloween
bat: night cave baseball vampire wings halloween
worm: garden bird soil long fishing small
snail: slow shell garden slime france spiral
tree: green leaf wood forest tall plant
leaf: tree green autumn plant fall salad
flower: garden plant spring pretty rose pot
rose: flower red love thorn garden romance
cactus: desert plant green sharp dry spikes
mushroom: forest pizza soup poison plant umbrella
grass: green garden cow football plant lawn
seed: plant garden grow small bird spring
bamboo: panda plant green asia stick tall
bone: dog skeleton white hard dinosaur body
heart: love red body cards beat valentine
brain: think clever head body mind zombie
tooth: white dentist mouth bite fairy smile
nose: face smell sneeze head clown breathe
hand: fingers body wave glove hold arm
foot: shoe body toes kick walk leg
hair: head brush long barber cut brown
beard: face hair man chin santa pirate
eye: see face look blue glasses body
finger: hand ring point body nail touch
mask: face hide carnival hero theatre halloween
glasses: eyes see read nerd sun drink
hat: head clothes magic sun cowboy winter
shirt: clothes button tie white cotton collar
dress: clothes wedding girl pretty dance princess
shoe: foot clothes walk leather lace box
boot: foot leather winter cowboy mud kick
sock: foot clothes wool pair smell puppet
glove: hand winter clothes boxing pair warm
scarf: neck winter wool warm clothes knit
coat: winter clothes warm paint rain button
belt: clothes leather trousers karate waist black
pocket: trousers clothes small money kangaroo keys
crystal: clear ball rock magic ice bright
king: royal crown chess castle cards queen
queen: royal crown chess castle bee england
prince: royal frog castle charming young crown
knight: castle sword horse armour chess brave
sword: knight sharp metal fight pirate samurai
shield: knight protect metal round fight hero
arrow: bow sharp direction point archer cupid
pirate: ship treasure sea parrot hook gold
ninja: japan black sword quiet fight turtle
cowboy: horse hat america west boots rope
wizard: magic beard old wand hat merlin
witch: broom magic halloween black hat cauldron
ghost: scary halloween white night haunted spirit
vampire: blood bat night teeth halloween scary
mummy: egypt pyramid scary mother ancient wrapped
giant: big tall myth beanstalk strong huge
fairy: wings magic small tooth myth princess
angel: wings white heaven christmas halo religion
clown: circus funny red nose laugh balloon
hero: brave cape strong save comic myth
spy: secret agent hide quiet code detective
doctor: hospital sick medicine white nurse help
nurse: hospital sick help medicine white care
teacher: school learn class apple students lesson
farmer: field cow tractor early barn harvest
chef: cooking kitchen restaurant hat white knife
pilot: plane fly sky airport uniform captain
soldier: army uniform fight march medal brave
police: uniform crime city car law badge
judge: court law wig decide crime contest
sailor: ship sea uniform navy knot anchor
artist: paint picture brush museum creative paris
baby: small cry milk young cute sleep
bride: wedding white dress marry flower love
wedding: love ring dress cake marry church
birthday: cake party gift candles year balloon
gift: birthday christmas wrap surprise ribbon party
party: dance music birthday friends balloon fun
dance: music party ballet move feet floor
song: music sing radio melody bird words
dream: sleep night wish bed imagine cloud
circle: round shape ring geometry pi wheel
square: shape corner four box chess city
triangle: shape three pyramid music corner geometry
mine: gold underground dig coal dark tunnel
oil: black fuel cooking car rich olive
iron: metal clothes hot heavy strong flat
glass: clear break window drink bottle fragile
wood: tree fire carpenter brown forest furniture
brick: wall red house build heavy square
wool: sheep warm winter knit soft jumper
silk: soft smooth worm china expensive scarf
paris: france city tower love art fashion
egypt: pyramid desert africa mummy camel ancient
japan: asia sushi island sun ninja karate
brazil: football carnival jungle south coffee beach
spring: flower season green jump coil water
autumn: leaf season brown fall wind harvest
winter: cold snow season christmas dark ice
summer: hot sun beach season holiday ice
night: dark moon stars sleep black owl
morning: coffee early sun breakfast alarm wake
shell: beach sea egg snail turtle hard
net: fishing tennis catch goal football web
web: spider internet sticky net silk site
trap: catch mouse hunting danger hide net
laser: light cut red beam science space
atom: small science energy physics bomb molecule
virus: sick computer small doctor cold spread
code: secret computer numbers spy program lock
`;

/** The same knowledge the other way round: one idea and the words it brings to mind. These links count a little less than the ones above. */
const IDEAS = `
food: apple lemon banana bread cheese rice noodle pizza cake cookie soup egg pancake popcorn potato tomato carrot onion honey butter chicken mushroom
cook: oven pepper onion salt egg soup butter knife potato rice oil chef fire spoon kettle plate
breakfast: egg milk coffee tea honey banana toast bread butter morning spoon
cinema: popcorn ticket star actor dark screen candy film hero
fly: plane rocket kite bird bee bat eagle balloon dragon angel witch pilot wing feather owl comet fairy arrow
swim: duck fish whale shark dolphin turtle penguin frog swan lake river ocean octopus crab island towel
ride: horse bicycle camel elephant train bus taxi truck surf skate canoe wave swing cowboy
transport: car train bus taxi truck plane ship canoe bicycle tractor rocket wheel road tunnel bridge airport ticket horse
building: castle tower school hospital library cinema theatre temple bank market farm brick pyramid airport museum window door
stone: rock castle pyramid cliff brick mountain diamond bridge cave statue road
ancient: castle sword crown knight ship horse map gold compass drum
paper: map ticket letter stamp kite book money ink glue scissors passport dice puzzle flag wallet
collect: stamp coin shell doll card book ticket honey pearl rock
break: egg glass bone mirror window plate bone ice heart wave shell cookie pencil
round: apple tomato wheel clock coin planet button drum crown pancake cookie pearl balloon eye medal melon table bucket nest circle dice goal shield
long: rope river train bridge road tunnel ladder scarf giraffe noodle flute worm belt hair needle sword summer winter
sharp: needle scissors pencil arrow tooth cactus knight glass fork
blow: flute trumpet whistle candle soup balloon fan nose storm wind kiss
loud: lion radio party train thunder rocket hammer engine volcano robot music parrot baby
quiet: night snow shadow mouse snail ghost sleep cat book swan fog
light: sun moon star lamp candle fire phone crystal glass window diamond laser balloon torch
dark: chocolate cave tunnel owl bat mine night cloud ink vampire forest coffee
hot: volcano desert fire soup oven tea coffee kettle engine chicken sand dragon iron
cold: ice snow winter penguin fridge ski skate night mountain ocean hockey scarf river
wet: rain river soap umbrella mud duck wave lake frog towel snow cloud fog
hard: rock diamond iron brick shell bone tooth nut chess ice helmet wood
soft: pillow blanket butter cloud snow sheep rabbit sock sand towel glove cake doll
sticky: glue candy mud web stamp jam paint cake
magic: ring lamp carpet crystal mushroom mirror wizard dragon sword frog puppet dream
story: dragon wolf giant king queen prince castle ghost pirate book fairy dream apple bear witch treasure
secret: mask treasure door cave map letter shadow spy ninja library pocket tunnel
hide: mask cave shadow treasure turtle snail ghost blanket forest curtain pocket hat fog
hunt: treasure lion owl eagle wolf dog arrow spider cat shark fox knight
fight: knight sword shield boxing ninja soldier pirate dragon lion samurai cowboy hero
army: soldier drum uniform flag boot helmet shield map truck medal knight ant
rich: king queen pearl crown treasure bank silk gold castle hotel
gift: flower ring necklace candy book toy doll perfume watch balloon scarf
love: ring rose song letter paris dance bride chocolate moon ring puppy
hospital: baby bed soap nurse doctor mask bone heart virus blood
clean: towel bucket mirror water dentist tooth soap glass
wash: hand hair face plate shirt sock towel dog window car
wear: ring crown hat mask glasses belt necklace glove boot shoe sock scarf coat shirt dress button zipper shield
clothes: button zipper pocket suitcase wool silk mirror needle iron
grow: tree flower hair seed baby grass carrot potato tomato beard rose bamboo mushroom apple
leaf: cactus forest salad flower rose bamboo grass banana jungle
garden: apple bee shovel snail butterfly rabbit swing slide cat onion bird
farm: egg milk dog wheat butter potato carrot fox mouse cheese mud honey rabbit
wild: horse eagle river jungle snake lizard shark fox mountain dragon
pet: rabbit mouse parrot turtle fish snake horse frog lizard
tail: mouse cat dog horse cow lion pig shark dolphin fox whale crab wolf peacock comet
legs: horse ant crab chair table frog spider octopus giraffe camel duck
egg: turtle snake duck eagle penguin owl swan dinosaur lizard frog cake
spots: dice dog cow ladybird mushroom frog
map: island country river mountain city compass globe treasure egypt brazil japan
country: egypt brazil japan flag king passport farm
africa: egypt pyramid drum desert snake sun diamond gorilla
asia: silk ninja dragon elephant tea panda tiger temple
europe: paris castle cheese piano train ski
america: cowboy football pizza rocket popcorn cinema
camping: fire forest lake torch rope mountain tent bear map boot blanket mushroom
holiday: beach passport hotel camera sun map ship ski plane island ticket sand
summer: beach melon tent swing hat ball glasses butterfly cherry grass
winter: glove scarf boot coat ice sock soup fire hockey wool penguin
party: cake candle song drum mask clown hat pizza game
music: bell dance song band whistle radio star angel party
children: doll puppet swing slide crayon school balloon clown kite candy toy cookie puzzle ball
toy: ball robot train kite puzzle bear dice car rocket duck
game: ball puzzle football tennis golf hockey party cards goal ring
point: star arrow needle finger compass goal pencil pen triangle map
team: football hockey police captain circus doctor
win: medal trophy crown chess race goal dice hero boxing
throw: ball dice dart stone snow pillow net
hold: hand bucket net basket glue glass cup key umbrella bottle pocket
open: window door key book bottle egg letter gift mouth shell umbrella
close: window door book eye zipper lock button umbrella
wall: shelf mirror clock castle paint brick spider map
desk: lamp computer pencil pen paper chair ruler book phone teacher
office: computer phone printer paper chair pen desk glue
machine: robot clock engine tractor phone oven fridge laser truck
wire: phone lamp radio web fence piano net
space: robot sun light moon alien sky telescope
sky: sun moon star kite eagle rocket balloon plane bat bird angel
paint: artist face egg wall nail door mask shell
draw: circle square triangle ruler paper ink face map
number: clock dice ruler phone coin code circle bank ticket
three: triangle bear mouse pig wish medal wheel
heavy: elephant rock whale piano gorilla suitcase cow giant oven statue tree
fast: train dog tiger car horse fox eagle laser arrow storm rabbit plane skate comet shark
slow: turtle tractor camel worm elephant cow ship panda
yellow: bee pencil duck crown cheese lamp corn
red: fire ant heart lobster brick chicken clown flag wagon onion
green: apple pear pea lizard turtle leaf dragon frog cactus tractor bottle
black: spider cat hat bat night umbrella piano shadow engine witch road ninja
white: bone tooth egg cloud paper swan ghost bread soap feather rabbit candle bear
orange: tiger fire fox basketball carrot sun autumn lion
wood: door chair shelf pencil ladder bridge puppet drum guitar ship floor arrow piano
glass: lamp crystal screen lake eye thermometer
gold: king queen pyramid star necklace wedding tooth temple bank crystal
metal: gold robot hammer bucket bell sword knife wheel ring shield train truck lock trophy silver crown engine zipper ladder
air: wheel bicycle bottle wave radio fog bubble rocket
smell: onion cheese soap sock smoke rose coffee mouse mud fire
cut: hair paper pizza grass cake diamond tree sword onion
funny: monkey clown puppet nose cartoon mask penguin
scary: shark wolf spider snake bat storm dragon lion mask night
night: moon star owl bat dream lamp ghost bed fox wolf vampire party
morning: bread egg bird bus sun tea newspaper shower
road: truck bus taxi bicycle wheel map tunnel bridge cow
city: bus bridge park library hotel taxi train tower road museum police cinema
work: farmer chef judge pilot computer coffee bee tractor office truck
child: baby school toy doll puppet school crayon balloon
strong: gorilla coffee lion hero giant horse rope chain bear castle wind
climb: tree mountain rope ladder cat goat rock wall cliff spider monkey
jump: frog rabbit kangaroo horse rope dolphin cat ski
dig: mine dog treasure worm garden tunnel bone rabbit potato
bite: dog shark spider apple snake vampire crocodile lion ant
bright: sun diamond gold lamp crystal laser
drink: bottle glass milk water lemon coconut melon ice honey
wind: kite sail flag leaf storm umbrella hair feather
tree: owl monkey nest bird paper apple lemon coconut leaf squirrel wood swing
baby: doll milk egg bird kangaroo panda soap
eyes: glasses mask potato owl needle onion needle spider
book: map ghost wizard code teacher library page
law: judge police prison soldier
time: morning night summer winter birthday spring autumn train
crime: spy mask bank prison lock code
`;

const WORDS = [];
const TAGS = new Map(); // word -> its links, strongest first
for (const line of LINES.trim().split('\n')) {
  const [w, rest] = line.split(':');
  const tags = rest.trim().split(/\s+/);
  if (w.length > 8 || tags.length < 5) continue;
  WORDS.push(w);
  TAGS.set(w, tags);
}
const OWN_LINKS = new Map([...TAGS].map(([w, t]) => [w, t.length])); // how many of a word's links are its own (the rest come from IDEAS)
for (const line of IDEAS.trim().split('\n')) {
  const [idea, rest] = line.split(':');
  for (const w of rest.trim().split(/\s+/)) if (TAGS.has(w) && w !== idea && !TAGS.get(w).includes(idea)) TAGS.get(w).push(idea);
}

/** Words people often type that mean one of the links above: "ocean life" style variety without listing every word twice. */
const ALIASES = Object.fromEntries(`
creature=animal beast=animal mammal=animal zoo=animal safari=africa feline=cat canine=dog puppy=dog kitten=cat pony=horse
marine=sea nautical=sea ocean=sea seaside=beach coast=beach shore=beach liquid=water aqua=water splash=water swimming=swim
freezing=cold chilly=cold frost=cold arctic=cold frozen=cold polar=cold warmth=warm heat=hot burning=hot boiling=hot spicy=hot
meal=dinner lunch=dinner supper=dinner food=eat edible=eat tasty=eat delicious=eat snack=eat dessert=sweet sugary=sweet
veggie=vegetable veg=vegetable baker=bakery bread=bakery cook=cooking recipe=cooking beverage=drink cutlery=kitchen
cash=money wealth=rich wealthy=rich fortune=rich expensive=rich precious=jewel jewellery=jewel jewelry=jewel gem=jewel
cosmos=space galaxy=space universe=space astronomy=space nasa=space heavens=sky flight=fly flying=fly aircraft=plane
journey=travel trip=travel tourist=travel tourism=travel vacation=holiday vehicle=car transport=travel traffic=road
instrument=music musical=music band=music orchestra=music melody=music tune=music sound=noise loudness=loud noisy=loud
attire=clothes clothing=clothes fashion=clothes outfit=clothes wear=clothes garment=clothes footwear=foot
monarch=royal royalty=royal throne=royal kingdom=royal medieval=knight armor=knight warrior=fight battle=fight war=fight weapon=sharp
spell=magic magical=magic sorcery=magic fantasy=myth mythical=myth legend=myth fairytale=myth monster=scary spooky=scary horror=scary fear=scary
crimson=red scarlet=red golden=gold color=colour colorful=colour colourful=colour gray=grey
athlete=sport sports=sport match=sport olympics=sport game=play games=game player=team toy=child toys=toy kid=child kids=child
job=work profession=work career=work medical=hospital ill=sick illness=sick health=doctor clinic=hospital
plants=plant nature=plant botany=plant woods=forest bush=garden bug=insect bugs=insect
building=house home=house room=house structure=building architecture=building
education=school student=school classroom=school lesson=school reading=read writing=write author=write novel=book
technology=computer tech=computer digital=computer electronic=electric electricity=electric device=machine
body=hand anatomy=body organ=body mankind=man sphere=round circular=round orb=round
tiny=small little=small mini=small huge=big large=big enormous=big gigantic=big massive=big lofty=tall height=high
asleep=sleep bedtime=sleep nap=sleep tired=sleep evening=night midnight=night dusk=night sunrise=morning dawn=morning
history=ancient antique=old rome=ancient greek=greece egyptian=egypt french=france italian=italy japanese=japan chinese=china
xmas=christmas santa=christmas celebration=party celebrate=party present=gift marriage=wedding romantic=love romance=love
cleaning=clean hygiene=clean washing=wash cutting=cut slicing=cut blade=sharp pointy=sharp
speed=fast quick=fast rapid=fast sluggish=slow silent=quiet silence=quiet whisper=quiet undercover=secret hidden=secret mystery=secret
flames=fire blaze=fire hazard=danger dangerous=danger risky=danger climate=weather forecast=weather
camp=camping hiking=mountain hike=mountain fisherman=fishing angler=fishing rodent=mouse primate=monkey
`.trim().split(/\s+/).map((p) => p.split('=')));

module.exports = { WORDS, TAGS, OWN_LINKS, ALIASES };
