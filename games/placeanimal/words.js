'use strict';
/**
 * What the bots know, by box. They answer from these lists and approve an answer with them when it looks like a word; a person may write anything.
 * An underscore stands for a space. Written for this game.
 */
const LISTS = {
  name: `Aaron Aisha Alex Amelia Anita Arjun Ava Ben Bella Bruno Bianca Bilal Carla Carlos Chloe Chris Clara Colin Dana Daniel David Deepa Diego Dora Elena Eli Emma Eric Esther Ethan
    Farah Felix Fiona Frank Freya Gabriel George Gina Grace Greta Hana Hannah Harry Helen Henry Hugo Ian Ida Imran Ines Irene Isaac Jack James Jamila Jane John Julia Kai Karen Karim Kate Kevin Kiran
    Lara Laura Leo Liam Lina Lucas Maria Mark Maya Mia Milan Mohan Nadia Naomi Nate Nina Noah Nora Olaf Olga Oliver Olivia Omar Oscar Pablo Paul Paula Peter Petra Priya Rahul Rachel Ravi Rita Robert Rosa
    Sam Sara Simon Sofia Sonia Steve Tara Theo Tina Tom Toni Tristan Uma Umar Ursula Usha Uwe Valerie Vera Victor Vijay Violet Wade Walter Wanda Wendy William Yara Yash Yusuf Yvonne Zach Zara Zoe Zane`,
  place: `Accra Algeria Amsterdam Argentina Athens Australia Bangkok Barcelona Belgium Berlin Boston Brazil Cairo Canada Chicago Chile China Copenhagen Dakar Delhi Denmark Dubai Dublin Ecuador Edinburgh Egypt Estonia Ethiopia
    Fiji Finland Florence Florida France Geneva Germany Ghana Glasgow Greece Hamburg Hanoi Havana Helsinki Hungary Iceland India Indonesia Ireland Istanbul Italy Jaipur Jakarta Jamaica Japan Jordan Kenya Kolkata Krakow Kuwait Kyoto
    Lagos Latvia Lima Lisbon London Lyon Madrid Malta Manchester Mexico Milan Morocco Moscow Mumbai Nairobi Naples Nepal Netherlands Norway Oman Osaka Oslo Ottawa Oxford Panama Paris Peru Poland Porto Portugal Prague
    Riga Romania Rome Rotterdam Russia Rwanda Scotland Seoul Singapore Spain Stockholm Sweden Sydney Tanzania Texas Thailand Tokyo Toronto Turkey Uganda Ukraine Uruguay Utah Utrecht Valencia Venice Vienna Vietnam Vilnius
    Wales Warsaw Washington Wellington Yemen York Yorkshire Yokohama Zagreb Zambia Zanzibar Zurich`,
  animal: `Alligator Alpaca Ant Antelope Armadillo Badger Bat Bear Beaver Bee Buffalo Butterfly Camel Cat Cheetah Chicken Cow Crab Crocodile Deer Dingo Dog Dolphin Donkey Duck Eagle Eel Elephant Elk Emu
    Falcon Ferret Flamingo Fox Frog Gazelle Gecko Giraffe Goat Goose Gorilla Hamster Hare Hedgehog Hippo Horse Hyena Ibex Iguana Impala Jackal Jaguar Jellyfish Kangaroo Kingfisher Kiwi Koala
    Lemur Leopard Lion Lizard Llama Lobster Lynx Meerkat Mole Monkey Moose Moth Mouse Narwhal Newt Nightingale Ocelot Octopus Orangutan Ostrich Otter Owl Panda Panther Parrot Peacock Penguin Pig Puma
    Rabbit Raccoon Rat Raven Reindeer Rhino Robin Salmon Seal Shark Sheep Snail Snake Spider Squirrel Swan Tiger Toad Toucan Trout Tuna Turkey Turtle Urchin Viper Vole Vulture Walrus Wasp Weasel Whale Wolf Wombat Worm Yak Zebra`,
  thing: `Anchor Apron Armchair Axe Bag Ball Basket Bed Bell Blanket Book Bottle Bucket Button Camera Candle Carpet Chair Clock Comb Cup Cushion Desk Dice Dictionary Doll Door Drum Duster Earring Easel Engine Envelope Eraser
    Fan Fence Flag Flute Fork Frame Fridge Garage Gate Glass Glasses Glove Glue Guitar Hairbrush Hammer Handle Hat Headphones Helmet Hook Hose Ice_skates Ink Iron Jacket Jar Jigsaw Jug Kettle Key Keyboard Kite Knife
    Ladder Lamp Laptop Letter Lock Magnet Map Marble Mask Mirror Mug Nail Napkin Necklace Needle Net Notebook Oar Oven Overcoat Paint Paper Pen Pencil Phone Piano Pillow Plate Purse Radio Raft Rake Razor Ring Rope Ruler
    Saw Scissors Shelf Shoe Soap Sofa Spoon Stapler Table Tape Teapot Telescope Tent Ticket Torch Towel Umbrella Uniform Vacuum Van Vase Violin Wallet Wardrobe Watch Wheel Whistle Window Yacht Yarn Yoyo Zip Zipper`,
  food: `Almonds Apple Apricot Asparagus Avocado Bacon Bagel Banana Beans Bread Broccoli Burger Butter Cake Carrot Cheese Cherry Chips Chocolate Curry Dal Dates Doughnut Dumplings Egg Eggplant Enchilada Falafel Figs Fish Fries Fudge
    Garlic Ginger Gnocchi Grapes Gravy Halloumi Ham Hazelnut Honey Hummus Ice_cream Iceberg_lettuce Icing Jackfruit Jam Jelly Juice Kale Kebab Ketchup Kiwi Lasagne Leek Lemon Lentils Lettuce Lime Mango Melon Milk Muffin Mushroom Mustard
    Naan Nachos Noodles Nuts Oats Olives Omelette Onion Orange Paella Pancake Papaya Pasta Peach Pear Pizza Popcorn Radish Raisins Raspberry Ravioli Rice Salad Salmon Samosa Sandwich Soup Spinach Strawberry
    Tacos Toast Tofu Tomato Tuna Turnip Udon Vanilla Vegetables Vinegar Waffle Walnut Watermelon Wrap Yam Yoghurt Zucchini`,
  job: `Accountant Actor Architect Artist Astronaut Baker Banker Barber Builder Butcher Captain Carpenter Chef Cleaner Coach Dancer Dentist Designer Detective Doctor Driver Editor Electrician Engineer Farmer Firefighter Fisherman Florist
    Gardener Geologist Goalkeeper Guard Guide Hairdresser Historian Host Hunter Illustrator Interpreter Inventor Investigator Janitor Jeweller Journalist Judge Juggler King Knitter Kitchen_porter Lawyer Lecturer Librarian Lifeguard
    Magician Manager Mechanic Midwife Miner Musician Nanny Nurse Nutritionist Officer Optician Organist Painter Pharmacist Photographer Pilot Plumber Politician Receptionist Reporter Researcher Roofer Sailor Scientist Secretary Singer Soldier
    Tailor Teacher Tour_guide Translator Tutor Umpire Upholsterer Vet Violinist Vocalist Waiter Watchmaker Weaver Welder Writer Yoga_teacher Zookeeper Zoologist`,
  wear: `Anklet Anorak Apron Armband Backpack Bandana Beanie Belt Blazer Boots Bow_tie Bracelet Cap Cape Cardigan Coat Crown Dress Dressing_gown Dungarees Earrings Eyepatch Evening_dress Fleece Flip_flops Fur_coat Fez
    Gilet Glasses Gloves Goggles Gown Hat Headband Heels Helmet Hoodie Insoles Jacket Jeans Jersey Jumper Jumpsuit Kaftan Kilt Kimono Kurta Lace Leggings Loafers Mask Mittens Moccasins Miniskirt
    Necklace Necktie Nightgown Overalls Overcoat Oxfords Pants Pendant Poncho Pullover Pyjamas Raincoat Ring Robe Rucksack Rubber_boots Sandals Sari Scarf Shirt Shoes Shorts Skirt Slippers Socks Suit Sweater
    T-shirt Tie Tights Tracksuit Trainers Trousers Tunic Turban Uniform Undershirt Underwear Veil Vest Visor Waistcoat Watch Wellies Wetsuit Wig Yoga_pants Zip_hoodie`,
  play: `Aikido Archery Aerobics Badminton Ballet Baseball Basketball Billiards Bingo Bowling Boxing Camping Canoeing Card_games Carrom Chess Climbing Cricket Curling Cycling Dancing Darts Diving Dominoes Drawing Embroidery Equestrian Exercise
    Fencing Fishing Football Foosball Gardening Golf Guitar Gymnastics Handball Hide_and_seek High_jump Hiking Hockey Hopscotch Horse_riding Ice_hockey Ice_skating Jigsaws Jogging Judo Juggling Jump_rope Karate Kayaking Kickboxing Kite_flying Knitting
    Lacrosse Long_jump Ludo Luge Magic Marathon Marbles Memory Music Netball Noughts_and_crosses Orienteering Origami Painting Photography Pilates Poker Pool Puzzles Polo Racing Reading Relay Rowing Rugby Running
    Sailing Singing Skating Skiing Snooker Soccer Squash Surfing Swimming Table_tennis Tag Tennis Trampoline Triathlon Unicycling Volleyball Video_games Walking Water_polo Weightlifting Wrestling Writing Yachting Yoga Zorbing`,
  nature: `Acorn Algae Almond_tree Aloe Apple_tree Ash Bamboo Bark Bay Beach Birch Blossom Bluebell Branch Bush Cactus Canyon Cave Cedar Cherry_tree Cliff Clover Cloud Coral Daffodil Dahlia Daisy Dandelion Desert Dew Dune Earth Elm Estuary Eucalyptus
    Fern Field Fir Fjord Flower Fog Forest Frost Garden Geranium Geyser Glacier Grass Gravel Hail Hazel Heather Hedge Hill Holly Hurricane Ice Iceberg Iris Island Ivy Jasmine Jungle Juniper Kelp Knoll
    Lagoon Lake Larch Lavender Leaf Lightning Lily Lotus Magnolia Maple Meadow Mist Moon Moss Mountain Mud Mushroom Nest Nettle Nut_tree Oak Oasis Ocean Orchard Orchid Palm Pebble Petal Pine Pond Poppy Puddle
    Rain Rainbow Reed Reef River Rock Root Rose Sand Sea Seed Shell Sky Snow Star Storm Stream Sun Sunflower Swamp Thistle Thorn Thunder Tide Tree Tulip Tundra Twig Undergrowth Valley Vine Violet Volcano
    Water Waterfall Wave Weed Willow Wind Wood Yew Yucca Zinnia`,
  home: `Armchair Alarm_clock Attic Balcony Basin Bath Bed Blanket Blender Bookcase Broom Bucket Candle Carpet Ceiling Chair Clock Cooker Cup Cupboard Curtain Cushion Desk Dish Dishwasher Door Doormat Drawer Dustbin Duvet
    Egg_timer Electric_kettle Extension_lead Fan Fireplace Floor Fork Freezer Fridge Frying_pan Garage Glass Grater Grill Hairdryer Hallway Hanger Heater Hatstand Hook Iron Ironing_board Ice_tray Jar Jug Juicer Kettle Key Kitchen Knife
    Ladder Ladle Lamp Lampshade Lid Lock Loft Mat Mattress Microwave Mirror Mop Mug Nail Napkin Night_light Notice_board Oven Ornament Pan Peg Pillow Plant_pot Plate Plug Pot Radiator Radio Rack Remote_control Roof Rug
    Saucepan Shelf Shower Sink Sofa Spoon Stairs Switch Table Tap Teapot Television Tile Toaster Towel Tray Umbrella_stand Utensils Vacuum_cleaner Vase Ventilator Wall Wardrobe Washing_machine Window Yoga_mat Zip_bag`,
};
const BOX = {
  name: 'Name', place: 'Place', animal: 'Animal', thing: 'Thing', food: 'Food or drink', job: 'Job', wear: 'Something to wear', play: 'Sport or hobby', nature: 'In nature', home: 'At home',
};
const SETS = {
  classic: { label: 'Classic', boxes: ['name', 'place', 'animal', 'thing'] },
  day: { label: 'Every day', boxes: ['food', 'job', 'wear', 'home'] },
  outdoors: { label: 'Out and about', boxes: ['place', 'nature', 'play', 'animal'] },
  mix: { label: 'Big mix', boxes: ['name', 'food', 'play', 'thing'] },
};

/** How answers are compared: no case, accents, spaces or signs, no leading article, no plural s. */
function plain(text) {
  const t = String(text || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/^(?:the|an|a)\s+(?=\S)/, '');
  const only = t.replace(/[^\p{L}\p{N}]/gu, '');
  return only.length > 3 && only.endsWith('s') && !only.endsWith('ss') ? only.slice(0, -1) : only;
}
const KNOWN = {}, BY_LETTER = {};
for (const [box, list] of Object.entries(LISTS)) {
  const words = list.trim().split(/\s+/).map((w) => w.replace(/_/g, ' '));
  KNOWN[box] = new Set(words.map(plain));
  BY_LETTER[box] = {};
  for (const w of words) (BY_LETTER[box][w[0].toUpperCase()] = BY_LETTER[box][w[0].toUpperCase()] || []).push(w);
}

/** More words that count without asking the table: more-words.js, every country, and the cities time zones are named after. The bots do not write them. */
const MORE = require('./more-words');
const ALSO = Object.fromEntries(Object.keys(LISTS).map((box) => [box, new Set((MORE[box] || '').trim().split(/\s+/).map((w) => plain(w.replace(/_/g, ' '))))]));
try {
  const country = new Intl.DisplayNames(['en'], { type: 'region' }), AZ = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  for (const a of AZ) for (const b of AZ) {
    const code = a + b, name = country.of(code);
    if (name && name !== code && !/unknown|pseudo|outlying|eurozone|united nations/i.test(name)) ALSO.place.add(plain(name));
  }
  for (const zone of Intl.supportedValuesOf('timeZone')) if (/^(?:Africa|America|Asia|Australia|Europe|Pacific|Atlantic|Indian)\//.test(zone)) ALSO.place.add(plain(zone.split('/').pop().replace(/_/g, ' ')));
} catch { /* a server without these names has the lists above */ }
for (const w of ['England', 'Scotland', 'Wales', 'USA', 'America', 'UK', 'Holland', 'Czech Republic', 'Burma', 'Ivory Coast', 'Turkey', 'Europe', 'Africa', 'Asia', 'Antarctica']) ALSO.place.add(plain(w));
/** Does the game itself know this answer for this box? */
const knows = (box, text) => { const p = plain(text); return KNOWN[box].has(p) || ALSO[box].has(p) || LEARNED[box].has(p); };

/** Words that tables approved and an admin then put on the list (db/learnedWords.js). They count like the words above. */
const LEARNED = Object.fromEntries(Object.keys(LISTS).map((box) => [box, new Set()]));
const learn = (box, text, on = true) => { const set = LEARNED[box], p = plain(text); if (!set || !p) return false; if (on) set.add(p); else set.delete(p); return true; };
/** Can this answer be suggested for the list? Letters only (with spaces, hyphens and apostrophes), and for a name one word, never a full name. */
const suggestable = (box, text) => { const t = String(text || '').trim(); return Boolean(BOX[box]) && /^\p{L}[\p{L}\p{M}' ’-]{1,23}$/u.test(t) && (box !== 'name' || !/\s/.test(t)); };

const EASY_LETTERS = 'ABCDFGHLMPRST'.split('');
const ALL_LETTERS = 'ABCDEFGHIJKLMNOPRSTUVWYZ'.split(''); // Q and X never come: hardly any box can be filled with them

module.exports = { BOX, SETS, KNOWN, knows, learn, suggestable, BY_LETTER, EASY_LETTERS, ALL_LETTERS, plain };
