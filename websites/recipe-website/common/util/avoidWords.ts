/**
 * The word list behind "who can't eat what" (`avoid.ts` reads it): for each
 * thing a guest may avoid, the words that name it, the words that often hide
 * it, and the words that only look like it.
 *
 * **This list can miss things.** It is words, not labels: a brand, a dish it
 * has never heard of or a new spelling goes by unseen. Nothing made from it may
 * say a dish is safe, or free of anything. `docs/who-cant-eat-what.md` has the
 * rules; `docs/avoid-word-list.md` is this list laid out to be read, written by
 * its test.
 *
 * Words are separated by commas, lowercase, without accents or apostrophes,
 * and singular ("egg" reads "eggs"). The longest phrase wins, so "coconut
 * milk" in `not` keeps "milk" from being read there. When in doubt a word goes
 * in `check`, never in `not`.
 *
 * Read from the food allergy lists of FARE (foodallergy.org, "Tips for avoiding
 * your allergens") and the Minnesota Department of Agriculture, the Celiac
 * Disease Foundation's sources of gluten, and the FDA's allergen guidance of
 * January 2025, then against the words of a thousand real recipes.
 */

export type AvoidKey =
  | "milk"
  | "egg"
  | "gluten"
  | "peanut"
  | "tree-nut"
  | "soy"
  | "sesame"
  | "fish"
  | "shellfish"
  | "meat"
  | "pork"
  | "alcohol";

export interface AvoidKind {
  key: AvoidKey;
  /** "milk": what a guest avoids, as a sentence says it. */
  label: string;
  /** Words that name it. */
  named: string;
  /** Words that may hold it, by why. */
  check: ReadonlyArray<readonly [why: string, words: string]>;
  /** Words with one of the others in them that are something else. */
  not: string;
  /** Marks that say it was left out: then the line is one to check. */
  free: string;
  /**
   * Letters that give it away inside a longer word nobody listed
   * ("shrimpburger"): one to check.
   */
  inside: string;
}

export const AVOID_KINDS: readonly AvoidKind[] = [
  {
    key: "milk",
    label: "milk",
    named: `milk, buttermilk, milkshake, milkfat, dairy, butter, buttercream,
      butterfat, butterscotch, beurre, ghee, cream, creamer, crema, creme,
      creme fraiche, creme brulee, half and half, half n half, whey, casein,
      caseinate, curds, lactose, lactalbumin, lactoglobulin, lactoferrin,
      cheese, cheesecake, chesse, cheez, cheddar, parmesan, parm, parmigiano,
      reggiano, mozzarella, feta, ricotta, gruyere, brie, camembert, gouda,
      swiss, provolone, monterey, monterrey, jack cheese, pepper jack,
      pepperjack, colby, cotija, queso, quesillo, oaxaca, pecorino, romano,
      locatelli, asiago, fontina, manchego, halloumi, paneer, mascarpone,
      burrata, stracciatella, stilton, gorgonzola, roquefort, chevre,
      neufchatel, havarti, muenster, munster, velveeta, kefalotyri, boursin,
      emmental, edam, grana padano, comte, taleggio, cheese curd, quesadilla,
      yogurt, yoghurt, kefir, labneh, skyr, siggis, chobani, custard, pudding,
      panna cotta, gelato, ice cream, sherbet, eggnog, alfredo, bechamel,
      tzatziki, raita, ranch, hollandaise, bearnaise, dulce de leche, latte,
      cappuccino, baileys, irish cream, rumchata, cajeta, clotted cream, blintz,
      hershey, duxelle, laughing cow`,
    check: [
      [
        "usually made with butter, milk or cream",
        `toffee, caramel, curd, lemon curd, mashed potato, puff pastry, pie
        crust, pie dough, pie shell, croissant, brioche, scone, biscuit, naan,
        frosting, fudge, mousse, ganache, truffle, pizza, gnocchi, risotto,
        beurre blanc, chowder, bisque, au gratin, scalloped potato`,
      ],
      [
        "usually has cheese in it",
        "pesto, caesar, lasagna, lasagne, ravioli, tortellini",
      ],
      [
        "often has milk in it, dark chocolate too",
        "chocolate, bittersweet, semisweet, semi sweet, morsel, white chocolate chip, candy, nougat, marshmallow creme, sprinkle",
      ],
      [
        "many have some milk in them",
        `margarine, whipped topping, cool whip, sausage, hot dog, hotdog, lunch
        meat, coconut milk powder, cookie butter, bread, bun, breadcrumb, bread
        crumb, protein powder`,
      ],
    ],
    not: `coconut milk, coconut cream, cream of coconut, coconut butter,
      almond milk, oat milk, soy milk, rice milk, cashew milk, hemp milk, nut
      milk, macadamia milk, soya milk, peanut butter, almond butter, cashew
      butter, nut butter, seed butter, sunflower butter, sunflower seed butter,
      apple butter, pumpkin butter, cocoa butter, shea butter, sesame butter,
      butter lettuce, butter bean, butterbean, butterfly, butterflied, butterball,
      butternut, buttercup, butterhead, butterhead lettuce, cream of tartar,
      creme de cacao, creme de cassis, creme de menthe, creme de violette,
      creme de mure, cream soda, cream sherry, swiss chard, swiss meringue,
      romano bean, bean curd, milk thistle, mellowcreme`,
    free: "dairy free, non dairy, nondairy, milk free, lactose free, vegan, plant based",
    inside: "butter, milk, cheese, yogurt",
  },
  {
    key: "egg",
    label: "egg",
    named: `egg, yolk, egg white, albumen, albumin, lysozyme, mayonnaise, mayo,
      kewpie, aioli, remoulade, tartar sauce, tartare sauce, hollandaise,
      bearnaise, meringue, eggnog, custard, royal icing, lemon curd, quiche,
      frittata, omelet, omelette, egg noodle, marshmallow fluff, marshmallow
      creme, macaron, macaroon, ladyfinger, savoiardi, brioche, challah,
      spaetzle, matzo ball, matzoh ball, surimi, advocaat, carbonara, pavlova, souffle, blintz, joconde, popover, dutch baby, zabaglione, creme brulee, flan`,
    check: [
      [
        "often made with egg",
        `pasta, noodle, ramen, chow mein, lo mein, spaghetti, macaroni, penne,
        linguine, fettuccine, rigatoni, ziti, lasagna, lasagne, orzo, ravioli,
        tortellini, pappardelle, tagliatelle, gnocchi, wrapper, wonton, gyoza,
        dumpling, meatball, meatloaf, mousse, ice cream, gelato, curd, batter,
        tempura, tenkasu, agedama, breaded, waffle, pancake, crepe, fritter,
        latke, crab cake, fish cake, croquette`,
      ],
      [
        "some have egg white in them",
        "marshmallow, nougat, marzipan, fondant, frosting, icing, candy",
      ],
      [
        "many are made with mayonnaise or egg",
        "caesar, ranch, coleslaw, slaw, potato salad, thousand island, green goddess, special sauce",
      ],
      [
        "an egg stand-in may still hold egg",
        "egg substitute, egg replacer, egg beater",
      ],
    ],
    not: `eggplant, egg plant, flax egg, chia egg, eggshell, slaw mix, coleslaw
      mix, rice noodle, glass noodle, cellophane noodle, shirataki, rice paper
      wrapper, zucchini noodle, pasta water, pasta sauce, scallion white, onion white, leek white`,
    free: "egg free, eggless, vegan, plant based",
    inside: "egg, mayo",
  },
  {
    key: "gluten",
    label: "wheat or gluten",
    named: `flour, wheat, wheatberry, all purpose, ap flour, self rising, gluten,
      bread, breadcrumb, bread crumb, breadstick, breading, panko, crouton,
      stuffing, toast, baguette, ciabatta, focaccia, sourdough, pumpernickel,
      levain, leaven, poolish, preferment, tangzhong, autolyse, biga, bun, roll,
      bagel, brioche, challah, croissant, shokupan, pita, naan, flatbread,
      lavash, roti, chapati, paratha, flour tortilla, burrito, biscuit, scone,
      muffin, cake, cupcake, cheesecake, shortcake, pancake, waffle, crepe,
      cookie, shortbread, brownie, blondie, donut, doughnut, pretzel, cracker,
      ritz, saltine, graham, oreo, biscoff, speculoos, gingersnap, gingerbread,
      ladyfinger, savoiardi, wafer, pastry, puff pastry, phyllo, filo, fillo,
      kataifi, crust, pie dough, pie shell, pizza, dough, wonton, gyoza,
      dumpling, shumai, egg roll, matzo, matzoh, matzah, matza, pasta,
      spaghetti, macaroni, penne, linguine, fettuccine, rigatoni, ziti, lasagna,
      lasagne, orzo, ravioli, tortellini, cannelloni, manicotti, pappardelle,
      tagliatelle, bucatini, cavatappi, rotini, farfalle, fusilli, ditalini,
      conchiglie, angel hair, vermicelli, gnocchi, noodle, ramen, udon, soba,
      chow mein, lo mein, couscous, bulgur, bulgar, farro, spelt, kamut,
      einkorn, emmer, durum, semolina, farina, freekeh, seitan, triticale, rye,
      barley, malt, malted, beer, lager, ale, stout, porter, pilsner, ipa, soy
      sauce, shoyu, teriyaki, hoisin, tianmianjiang, tempura, tenkasu, agedama,
      roux, bechamel, cream of wheat, bisquick, cake mix, brownie mix, strudel,
      streusel, crumble topping, orecchiette, elbow macaroni, tonkatsu sauce,
      jonnycake mix, cornbread, corn dog,
      blintz, joconde, pancit, sando, hushpuppy, popover, dutch baby`,
    check: [
      [
        "may be made with wheat",
        "tortilla, wrapper, taco shell, tortilla chip, batter, breaded, crumb, crumble, crisp topping, tostada, empanada, tamale, fritter, falafel, hash brown, tater tot, croquette, rice cracker, corn flake, chex, rice krispie, cereal, granola, muesli, granola bar, starter, sponge, pie, gravy, cheese sauce, latke",
      ],
      [
        "oats often share mills with wheat",
        "oat, oatmeal, oat flour, oat milk",
      ],
      [
        "usually has wheat or barley in it",
        "gochujang, ssamjang, doubanjiang, miso, black bean sauce, oyster sauce, curry roux, curry cube, ponzu, yakisoba sauce, takoyaki sauce, okonomiyaki sauce, kecap manis, maggi, tamari, soy glaze, unagi sauce, eel sauce, worcestershire, barbecue sauce, bbq sauce",
      ],
      [
        "often stretched with wheat",
        "surimi, imitation crab, sausage, meatball, meatloaf, hot dog, hotdog, veggie burger, asafoetida, hing",
      ],
      [
        "some have wheat or barley malt in them",
        "licorice, candy, malted milk, ovaltine, brown rice syrup, modified starch, brewers yeast",
      ],
    ],
    not: `rice flour, almond flour, coconut flour, chickpea flour, gram flour,
      corn flour, cornflour, tapioca flour, potato flour, cassava flour, sorghum
      flour, teff flour, millet flour, buckwheat flour, quinoa flour, soy flour,
      mochi flour, masa harina, buckwheat, glutinous rice, glutinous rice flour, rice noodle, glass
      noodle, cellophane noodle, sweet potato noodle, shirataki, zucchini
      noodle, rice vermicelli, rice paper, rice paper wrapper, rice cake, corn
      tortilla, ginger ale, ginger beer, root beer, birch beer, pasta sauce,
      pizza sauce, pizza cheese, crab cake seasoning, gingerbread spice`,
    free: "gluten free, wheat free, gf",
    inside: "flour, bread, wheat, noodle, pasta",
  },
  {
    key: "peanut",
    label: "peanuts",
    named: `peanut, groundnut, goober, monkey nut, arachis, nut, mixed nut, beer
      nut, nut meat, trail mix, reeses, snickers, butterfinger, nutter butter,
      satay`,
    check: [
      [
        "often made with peanuts",
        "mole, pad thai, kung pao, gado gado, dan dan, massaman, enchilada sauce, egg roll",
      ],
      [
        "often made beside peanuts, or with them",
        "candy, candies, nougat, marzipan, chocolate, bittersweet, semisweet, semi sweet, morsel, granola, muesli, granola bar, m and m, ice cream, sprinkle, sunflower seed",
      ],
    ],
    not: `pine nut, brazil nut, macadamia nut, tiger nut, cashew nut, pecan nut,
      hazel nut, nut free, nutmeg, coconut, butternut, chestnut, doughnut,
      donut, walnut, hazelnut, water chestnut, nutritional, nutty, nutella`,
    free: "peanut free, nut free",
    inside: "peanut",
  },
  {
    key: "tree-nut",
    label: "tree nuts",
    named: `almond, walnut, pecan, cashew, pistachio, hazelnut, hazel nut,
      filbert, macadamia, brazil nut, pine nut, pignoli, pignolia, pinon, pinyon,
      heartnut, nut, mixed nut, nut meat, trail mix, praline, marzipan, almond
      paste, nutella, gianduja, frangipane, orgeat, frangelico, nocino, dukkah,
      duqqa, romesco, baklava, amandine, almondine, macaron,
      joconde`,
    check: [
      [
        "usually made with nuts",
        "pesto, amaretto, amaretti, falernum, nougat, macaroon, biscotti, florentine, korma, mole, mortadella, waldorf, caponata, turron, rocher",
      ],
      [
        "often made beside nuts, or with them",
        "candy, candies, chocolate, bittersweet, semisweet, semi sweet, morsel, granola, muesli, granola bar, cereal, ice cream, sprinkle, barbecue sauce, bbq sauce",
      ],
      [
        "off the FDA's list of tree nuts since 2025, but some people avoid it",
        "coconut, chestnut, hickory nut, beechnut, butternut nut, ginkgo, lychee, lichee, litchi, pili nut, shea, chinquapin, kola nut",
      ],
    ],
    not: `peanut, groundnut, beer nut, tiger nut, nutmeg, butternut, butternut
      squash, doughnut, donut, water chestnut, nutritional, nutty, nutter
      butter`,
    free: "nut free, tree nut free",
    inside: "almond, walnut, pecan, cashew, pistachio, hazelnut",
  },
  {
    key: "soy",
    label: "soy",
    named: `soy, soya, soybean, soy sauce, shoyu, tamari, tofu, bean curd,
      aburaage, yuba, okara, tempeh, natto, miso, edamame, doenjang, ssamjang,
      doubanjiang, tianmianjiang, black bean sauce, fermented black bean, hoisin,
      teriyaki, ponzu, kecap manis, tvp, textured vegetable protein, unagi
      sauce, eel sauce, yakisoba sauce, tonkatsu sauce`,
    check: [
      [
        "usually has soy in it",
        "gochujang, oyster sauce, takoyaki sauce, okonomiyaki sauce, maggi, worcestershire, bulgogi, char siu, cha siu, veggie burger, curry roux, imitation crab, surimi",
      ],
      [
        "often soybean oil, or made with it",
        "vegetable oil, shortening, margarine, mayonnaise, mayo, cooking spray, nonstick spray, non stick spray, crisco",
      ],
      [
        "often has soy lecithin in it",
        "chocolate, bittersweet, semisweet, semi sweet, morsel, candy, lecithin, sprinkle, bread, bun, breadcrumb, bread crumb, panko, cracker, cookie, ice cream, protein powder",
      ],
      [
        "often stretched with soy",
        "sausage, hot dog, hotdog, meatball, bouillon",
      ],
    ],
    not: "",
    free: "soy free",
    inside: "soy, tofu",
  },
  {
    key: "sesame",
    label: "sesame",
    named: `sesame, tahini, tahina, tehina, hummus, houmous, halva, halvah, zaatar,
      za atar, dukkah, duqqa, gomasio, furikake, shichimi, togarashi, benne,
      benniseed, gingelly, til seed, til oil, sim sim, everything bagel,
      everything seasoning, everything but the bagel, la yu, layu, baba ganoush,
      baba ghanoush`,
    check: [
      [
        "usually has sesame in it",
        "falafel, tonkatsu sauce, hoisin, ssamjang, bulgogi, bibimbap, gyoza sauce, dumpling sauce, sushi, chili crisp, chile crisp, poke, teriyaki",
      ],
      [
        "often has sesame on it or in it",
        "bread, bun, bagel, breadcrumb, bread crumb, panko, breadstick, cracker, pretzel, granola, muesli, granola bar, veggie burger",
      ],
    ],
    not: "",
    free: "sesame free",
    inside: "sesame, tahini",
  },
  {
    key: "fish",
    label: "fish",
    named: `fish, seafood, salmon, lox, tuna, cod, haddock, halibut, tilapia,
      trout, snapper, swordfish, catfish, whitefish, kingfish, bluefish,
      monkfish, mackerel, sardine, sprat, anchovy, anchovie, herring, kipper,
      bass, flounder, sole fillet, grouper, mahi, perch, pike, pollock, pollack,
      branzino, hake, turbot, sturgeon, barramundi, arctic char, eel, unagi,
      shark, skate wing, caviar, roe, ikura, tobiko, masago, bottarga, baccala,
      bacalao, bonito, katsuobushi, dashi, hanpen, kamaboko, narutomaki,
      chikuwa, oden, fish sauce, nam pla, nuoc mam, nuoc cham, surimi, imitation
      crab, lutefisk, isinglass, bouillabaisse, cioppino, sashimi`,
    check: [
      [
        "usually has anchovy or fish in it",
        "worcestershire, caesar, puttanesca, tapenade, green goddess, furikake, kimchi, sushi, poke, bloody mary mix, tonkatsu sauce, takoyaki sauce, okonomiyaki sauce, takoyaki, ramen broth, remoulade, xo sauce, pad thai, gentlemans relish",
      ],
      [
        "some brands have anchovy in them",
        "barbecue sauce, bbq sauce, steak sauce",
      ],
    ],
    not: `shellfish, crayfish, crawfish, cuttlefish, swedish fish, goldfish, fish out, pike place, bass ale`,
    free: "fish free, vegan, vegetarian, plant based",
    inside: "fish, anchov, salmon",
  },
  {
    key: "shellfish",
    label: "shellfish",
    named: `shellfish, seafood, shrimp, prawn, crab, crabmeat, lobster, crawfish,
      crayfish, crawdad, langoustine, langouste, scampi, krill, scallop, clam,
      clamato, littleneck, quahog, mussel, oyster, oyster sauce, squid, calamari,
      octopus, cuttlefish, abalone, conch, snail, escargot, cockle, whelk,
      periwinkle, sea urchin, uni, geoduck, belacan, xo sauce, takoyaki,
      bouillabaisse, cioppino, jambalaya, gumbo, paella`,
    check: [
      [
        "usually has shrimp in it",
        "kimchi, curry paste, sambal, pad thai, shumai, wonton, spring roll, summer roll",
      ],
      [
        "often has real shellfish in it",
        "surimi, imitation crab, fish stock, fish broth, sushi, crab boil, seafood seasoning, clam base, chowder",
      ],
    ],
    not: `oyster mushroom, king oyster, king oyster mushroom, oyster cracker,
      lobster mushroom, crab apple, crabapple, scalloped, clamshell, crab cake seasoning, soup bone`,
    free: "shellfish free, vegan, vegetarian, plant based",
    inside: "shrimp, prawn, crab, lobster, clam",
  },
  {
    key: "meat",
    label: "meat",
    named: `meat, beef, chicken, turkey, pork, ham, bacon, lamb, mutton, veal, duck,
      goose, venison, bison, rabbit, quail, hen, poultry, sausage, chorizo,
      salami, pepperoni, prosciutto, pancetta, guanciale, lardo, lardon,
      capicola, sopressata, soppressata, mortadella, bologna, hot dog, hotdog,
      frankfurter, bratwurst, kielbasa, linguica, andouille, longganisa,
      hamonado, meatball, meatloaf, hamburger, hambagu, steak, brisket, short
      rib, spare rib, sparerib, back rib, baby back, prime rib, rib eye, ribeye,
      rib roast, rib chop, sirloin, tenderloin, chuck, flank, oxtail, shank,
      hock, trotter, liver, pate, foie gras, giblet, neck bone, bone marrow, bone
      broth, lard, tallow, suet, schmaltz, dripping, gelatin, gelatine, jello,
      demi glace, consomme, jerky, pastrami, corned beef, spam, carnitas,
      barbacoa, birria, al pastor, chicharron, bolognese, char siu, cha siu,
      drumstick, drummie, thigh, wing, pulled pork, roast beef, cutlet, knox`,
    check: [
      [
        "usually made from meat unless it says vegetable",
        "broth, stock, bouillon, gravy, au jus, ramen broth, soup, better than bouillon, french onion",
      ],
      [
        "usually has gelatin in it, which is made from animals",
        "marshmallow, gummy, gummi, fluff, candy corn, mellowcreme, panna cotta, mousse, frosted cereal",
      ],
      [
        "often made with lard, or with meat",
        "refried bean, baked bean, pork and bean, mincemeat, dumpling, gyoza, shumai, wonton, ravioli, tortellini, egg roll, spring roll, tamale, stuffing, chili, ragu, meat sauce, burger, patty, breast, rib, bone",
      ],
      [
        "some brands have meat stock in them",
        "curry roux, curry cube, onion soup mix",
      ],
    ],
    not: `vegetable broth, vegetable stock, veggie broth, veggie stock, vegetable
      bouillon, mushroom broth, mushroom stock, corn stock, kombu dashi, beefsteak
      tomato, beef tomato, celery rib, rib celery, rib of celery, celery stalk
      rib, cauliflower steak, cabbage steak, hamburger bun, burger bun, hot dog
      bun, hotdog bun, slider bun, hamburger dill, poultry seasoning, steak
      seasoning, montreal steak, wild
      turkey, grey goose, chili powder, chili flake, chili pepper, chili oil,
      chili crisp, chili garlic, chili garlic sauce, chili sauce, chili bean
      paste, chili paste, chili lime, sweet chili, red chili, green chili, thai
      chili, dried chili, chili flakes, coconut meat, nut meat, crab meat,
      lobster meat, duck sauce, bone dry, herring bone,
      ancho chili, chipotle chili, chili threads, chili pod, stewed tomato,
      birds eye chili, kashmiri chili, chili in adobo`,
    free: "vegan, vegetarian, veggie, meatless, plant based",
    inside: "beef, chicken, sausage",
  },
  {
    key: "pork",
    label: "pork",
    named: `pork, ham, bacon, prosciutto, pancetta, guanciale, lardo, lardon, lard,
      capicola, sopressata, soppressata, mortadella, spam, carnitas, al pastor,
      chicharron, bratwurst, longganisa, hamonado, trotter, pig, char siu, cha
      siu, tonkatsu, katsu sando, pulled pork, ham hock, salt pork, fatback`,
    check: [
      [
        "usually pork unless it says otherwise",
        "sausage, chorizo, salami, pepperoni, kielbasa, linguica, andouille, hot dog, hotdog, frankfurter, bologna, spare rib, sparerib, baby back, back rib, rib, meatball, meatloaf, dumpling, gyoza, shumai, wonton, egg roll, ground meat, burger blend, hambagu, bolognese, ragu, patty",
      ],
      [
        "often made with lard or pork",
        "refried bean, baked bean, pork and bean, tamale, ramen broth, ramen, collard green, dripping",
      ],
      [
        "gelatin is often made from pork",
        "gelatin, gelatine, jello, knox, marshmallow, gummy, gummi, fluff, candy corn, mellowcreme, panna cotta",
      ],
    ],
    not: `celery rib, rib celery, rib of celery, beef rib, beef short rib, beef back rib,
      short rib, prime rib, rib eye, rib roast, turkey bacon, beef bacon, turkey ham, coconut bacon, tonkatsu sauce, chicken meatball, turkey
      meatball, hamburger, hamburger bun`,
    free: "pork free, halal, vegan, vegetarian, plant based, veggie, meatless",
    inside: "pork, bacon",
  },
  {
    key: "alcohol",
    label: "alcohol",
    named: `wine, beer, lager, ale, stout, porter, pilsner, ipa, hard cider,
      vodka, gin, rum, tequila, mezcal, whiskey, whisky, bourbon, scotch, islay,
      single malt, brandy, cognac, armagnac, calvados, pisco, cachaca, aquavit,
      absinthe, herbsaint, pastis, ouzo, arak, grappa, kirsch, vermouth, aperol,
      campari, contratto, cocchi, lillet, chartreuse, amaro, fernet, galliano,
      benedictine, liqueur, liquor, cointreau, triple sec, grand marnier, curacao,
      kahlua, amaretto, limoncello, baileys, irish cream, rumchata, frangelico,
      sambuca, st germain, creme de, creme de cacao, creme de cassis, creme de
      menthe, creme de violette, creme de mure, cassis, schnapps, pimms, sherry,
      port wine, tawny port, ruby port, madeira, maderia, marsala, sake, junmai,
      ginjo, mirin, soju, shaoxing, prosecco, champagne, cava, cremant, cabernet,
      sauvignon, chardonnay, merlot, riesling, pinot, rose wine, burgundy,
      chianti, falernum, bitters, angostura, peychauds, blanco tequila, reposado,
      overproof, everclear, moonshine, sangria, blue curacao, alcohol`,
    check: [
      [
        "made with alcohol, in small amounts",
        "vanilla extract, almond extract, peppermint extract, lemon extract, orange extract, rum extract, extract, vanilla, dijon, tiramisu",
      ],
      [
        "may be the alcoholic kind",
        "aperitif, spirit, cider, shrub, rum cake, beer batter, punch, kombucha",
      ],
    ],
    not: `wine vinegar, red wine vinegar, white wine vinegar, rice wine vinegar,
      sherry vinegar, champagne vinegar, cider vinegar, apple cider vinegar,
      apple cider, sweet cider, malt vinegar, ginger ale, ginger beer, root beer,
      birch beer, champagne mango, scotch bonnet, vanilla bean, vanilla ice cream, vanilla yogurt, vanilla
      wafer, vanilla pudding, malt extract, yeast extract, meat extract, french
      vanilla`,
    free: "non alcoholic, nonalcoholic, alcohol free, zero proof, na",
    inside: "",
  },
];

/**
 * Foods made somewhere else, whose own label or recipe says what is in them:
 * a line that names one is one to check, whatever the guest avoids among
 * `keys`.
 */
export const LABEL_FOODS: ReadonlyArray<{
  why: string;
  words: string;
  keys: readonly AvoidKey[];
}> = [
  {
    why: "the line doesn't say what is in it",
    words: `see note, see recipe, recipe below, of choice, of your choice, your
      choice, your favorite, your favourite, topping,
      filling, mix in, add in, any extra, whatever you like, anything else you like, fixings, condiment`,
    keys: AVOID_KINDS.map(({ key }) => key),
  },
  {
    why: "bottled or mixed: its label says what is in it",
    words: `sauce, dressing, vinaigrette, marinade, seasoning, seasoning mix, spice
      mix, mix, rub, glaze, salsa, dip, spread, relish, chutney, curry paste,
      paste, kimchi, soup, bbq, barbecue, tare`,
    keys: [
      "milk",
      "egg",
      "gluten",
      "peanut",
      "tree-nut",
      "soy",
      "sesame",
      "fish",
      "shellfish",
    ],
  },
  {
    why: "bought ones may have it in them: read the label",
    words: "broth, stock, bouillon, gravy, dashi, adobo",
    keys: ["milk", "gluten", "soy"],
  },
  {
    why: "baked goods often have it in them",
    words: `bread, bun, roll, bagel, brioche, challah, croissant, biscuit, scone,
      muffin, cornbread, cake, cupcake, cookie, brownie, cracker, crouton,
      pastry, pie crust, pie dough, pie shell, crust, pizza dough, naan, pita,
      flatbread, waffle, pancake, donut, doughnut, stuffing, graham, oreo,
      biscoff, gingersnap, ladyfinger, pretzel, shortbread, phyllo, filo,
      breadcrumb, bread crumb, panko, wafer`,
    keys: ["milk", "egg", "peanut", "tree-nut", "soy", "sesame"],
  },
];

/** Label foods that are plain enough to read as written. */
export const PLAIN_FOODS = `tomato paste, tomato sauce, applesauce, apple sauce,
  hot sauce, tabasco, cranberry sauce, soy sauce, fish sauce, garlic paste, ginger
  paste, vanilla bean paste, miso paste, tamarind paste, anchovy
  paste, almond paste, sesame paste, mix well, old fashioned
  rolled oat, mix together`;

/**
 * Ordinary words a letter away from a listed one, or with one inside: mustard
 * is no custard.
 */
export const ORDINARY_WORDS = `mustard, cherry, masala, reggiano, melted, salted, cracked, cannellini,
  saline, salting, polish, button, bitter, better, dipping, ripping, nonino,
  heering, veggie, melting, smelted, mashed, crackle, sliced, dredged, roller,
  tossed, shelled, pressed, rested, crusted, crusty, toasted, sprint, whisked,
  granular, scalloped, whitish, floured`;

/** Kitchen things named for a food: never the food, whoever is asking. */
export const TOOLS = `cake pan, cake tin, cake stand, cake tester, cake board,
  muffin tin, muffin cup, muffin pan, muffin liner, cupcake liner, cookie sheet,
  cookie cutter, cookie scoop, cookie press, bread knife, bread machine, bread
  pan, bread board, pie dish, pie plate, pie pan, pie tin, pie weight, pizza
  stone, pizza peel, pizza cutter, pizza pan, pastry brush, pastry bag, pastry
  cutter, pastry blender, pastry tip, pastry wheel, waffle iron, waffle maker,
  dough hook, dough scraper, dough cutter, pasta machine, pasta maker, pasta
  roller, pasta pot, candy thermometer, meat thermometer, meat mallet, meat
  grinder, steak knife, egg timer, egg slicer, egg beater attachment, butter
  knife, butter dish, milk frother, cheese grater, cheese knife, cheesecloth,
  cheese cloth, ice cream scoop, ice cream maker, ice cream machine, fish
  spatula, fish turner, clam knife, oyster knife, soup pot, soup bowl, soup
  spoon, stock pot, sauce pan, wine glass, champagne flute,
  champagne glass, beer mug, sandwich bag, nut milk bag`;
