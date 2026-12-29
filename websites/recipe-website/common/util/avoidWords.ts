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

/** Pasta by its shapes: wheat unless the line says otherwise, and often egg. */
const PASTA = `pasta, spaghetti, spaghettini, spaghettoni, macaroni, maccheroni, penne,
      pennette, linguine, linguini, fettuccine, fettucine, fettuccini,
      fettucini, rigatoni, ziti, lasagna, lasagne, orzo, risoni, ravioli,
      raviolini, tortellini, tortelloni, tortelli, cappelletti, agnolotti,
      anolini, mezzelune, cannelloni, manicotti, pappardelle, tagliatelle,
      tagliolini, tagliarini, trenette, bucatini, perciatelli, bigoli, pici,
      capellini, angel hair, vermicelli, fideo, fedelini, cavatappi, cellentani,
      rotini, fusilli, fusilloni, gemelli, farfalle, farfalline, bow tie,
      bowtie, ditalini, ditali, tubetti, tubettini, conchiglie, conchigliette,
      conchiglioni, pasta shell, shell pasta, small shell, medium shell,
      large shell, jumbo shell, mini shell, stuffed shell, shells and cheese,
      lumache, lumaconi, pipette, pipe rigate, campanelle, cascatelli,
      casarecce, cavatelli, strozzapreti, trofie, radiatore, radiatori, mafalda,
      mafaldine, reginetti, paccheri, calamarata, mezze maniche, garganelli,
      malloreddus, gnocchetti, maltagliati, orecchiette, tortiglioni,
      mostaccioli, anelli, anelletti, stelline, stellini, pastina,
      acini di pepe, acini, fregola, fregula, rotelle, ruote, wagon wheel,
      gigli, elbow, elbow macaroni, alphabet pasta, gnocchi, spaetzle, spatzle,
      kluski, pierogi, pirogi, pelmeni, vareniki, manti, maultaschen, kreplach`;

/** Noodles and dumplings of East Asia that are made with wheat. */
const WHEAT_NOODLES = `ramen, ramyun, ramyeon, udon, soba, somen, soumen, hiyamugi, kishimen,
      saimin, chow mein, lo mein, yakisoba, la mian, misua, mee goreng, hokkien,
      kalguksu, jajangmyeon, jjajangmyeon, wonton, gyoza, jiaozi, potsticker,
      pot sticker, dumpling, shumai, shu mai, siu mai, siomai, mandu, momo,
      xiao long bao, soup dumpling, lumpia`;

/** Chocolate bars and candies by brand, all with milk in them. */
const MILK_CANDY = `m and m, m and ms, mandm, mandms, mnm, mnms, reeses, reeses pieces,
      snickers, twix, kit kat, kitkat, milky way, three musketeers, musketeers,
      butterfinger, baby ruth, payday, pay day candy, almond joy, mounds bar,
      heath, skor, rolo, toblerone, ferrero, rocher, kinder, cadbury, lindor,
      mr goodbar, goodbar, crunch bar, whopper candy, maltesers, malteser,
      andes mint, york peppermint, caramello, werthers, tootsie roll,
      nestle crunch, bounty bar, mars bar, ghirardelli square, hershey,
      hershey kiss, baci`;

/** Pork by its cured cuts and its dishes, whatever language names it. */
const PORK_NAMES = `prosciutto, pancetta, guanciale, lardo, lardon, capicola, capicolla,
      capicollo, capocollo, cappicola, gabagool, coppa, speck, culatello, jamon,
      iberico, sopressata, soppressata, mortadella, finocchiona, nduja,
      cotechino, porchetta, salumi, salume, saucisson, salchichon, sobrasada,
      tasso, spam, scrapple, liverwurst, braunschweiger, bratwurst, weisswurst,
      gammon, rasher, fatback, crackling, cracklin, pork rind, boston butt,
      trotter, jowl, carnitas, al pastor, chicharron, cochinita, lechon, pernil,
      tocino, longganisa, longaniza, hamonado, chashu, chasu, cha shu, char siu,
      cha siu, chinese sausage, lap cheong, lap xuong, lop cheong, tonkotsu,
      samgyeopsal, bossam, kalua, morcilla, black pudding, blood sausage,
      boudin, headcheese, slim jim`;

/** Beers by style and by brand: barley or wheat, and alcohol. */
const BEER = `beer, lager, ale, stout, porter, pilsner, pilsener, ipa, hefeweizen,
      witbier, saison, kolsch, dunkel, bock, doppelbock, lambic, gose, dubbel,
      tripel, guinness, budweiser, heineken, modelo, corona, coors, pabst,
      michelada`;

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
      duxelle, laughing cow, nutella, philadelphia, babybel, cheeto, cheetos,
      cheez whiz, cheez it, reddi wip, reddi whip, yoplait, fage, oikos,
      ovaltine, nesquik, bocconcini, ciliegine, mizithra, myzithra, limburger,
      jarlsberg, raclette, reblochon, gjetost, quark, fromage, farmers cheese,
      cambozola, caciocavallo, scamorza, parmigiana, stracchino, crescenza,
      robiola, requeson, idiazabal, mahon, kasseri, kashkaval, wensleydale,
      caerphilly, double gloucester, red leicester, port salut, danish blue,
      khoya, khoa, mawa, malai, rasmalai, gulab jamun, kulfi, lassi, ayran,
      doogh, dahi, kheer, tres leches, leche, lait, smetana, macchiato, cortado,
      tiramisu, cannoli, semifreddo, stroganoff, makhani, rarebit, poutine,
      yorkshire pudding, creamsicle, frappuccino, milo, ${MILK_CANDY}`,
    check: [
      [
        "usually made with butter, milk or cream",
        `toffee, caramel, curd, lemon curd, mashed potato, puff pastry,
      pie crust, pie dough, pie shell, croissant, brioche, scone, biscuit,
      naan, frosting, fudge, mousse, ganache, truffle, pizza, gnocchi,
      risotto, chowder, bisque, au gratin, scalloped potato, eclair,
      profiterole, madeleine, financier, danish, babka, panettone, pandoro,
      stollen, kringle, kolache, strudel, tikka masala, korma, kouign amann,
      clafoutis, crumpet, popover, choux, mocha, chai, horchata, bavarois,
      english toffee, praline`,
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
        `margarine, whipped topping, cool whip, sausage, hot dog, hotdog,
      lunch meat, coconut milk powder, cookie butter, bread, bun, breadcrumb,
      bread crumb, protein powder, miracle whip, country crock, smart balance,
      nilla wafer, vanilla wafer, dorito, doritos, bisquick, jiffy, pillsbury,
      instant potato, stove top, granola bar, protein bar, clif bar, kind bar,
      caramel corn, cracker jack`,
      ],
    ],
    not: `coconut milk, coconut cream, cream of coconut, coconut butter,
      almond milk, oat milk, soy milk, rice milk, cashew milk, hemp milk,
      nut milk, macadamia milk, soya milk, peanut butter, almond butter,
      cashew butter, nut butter, seed butter, sunflower butter,
      sunflower seed butter, apple butter, pumpkin butter, cocoa butter,
      shea butter, sesame butter, butter lettuce, butter bean, butterbean,
      butterfly, butterflied, butterball, butternut, buttercup, butterhead,
      butterhead lettuce, cream of tartar, creme de cacao, creme de cassis,
      creme de menthe, creme de violette, creme de mure, cream soda,
      cream sherry, swiss chard, swiss meringue, romano bean, bean curd,
      milk thistle, mellowcreme`,
    free: "dairy free, non dairy, nondairy, milk free, lactose free, vegan, plant based",
    inside: "butter, milk, cheese, yogurt",
  },
  {
    key: "egg",
    label: "egg",
    named: `egg, yolk, egg white, albumen, albumin, lysozyme, mayonnaise, mayo,
      kewpie, aioli, remoulade, tartar sauce, tartare sauce, hollandaise,
      bearnaise, meringue, eggnog, custard, royal icing, lemon curd, quiche,
      frittata, omelet, omelette, egg noodle, marshmallow fluff,
      marshmallow creme, macaron, macaroon, ladyfinger, savoiardi, brioche,
      challah, matzo ball, matzoh ball, surimi, advocaat, carbonara,
      pavlova, souffle, blintz, joconde, popover, dutch baby, zabaglione,
      creme brulee, flan, miracle whip, hellmanns, best foods mayonnaise, nog,
      sabayon, zabaione, tamago, tamagoyaki, chawanmushi, okonomiyaki,
      spanish tortilla, strata, shakshuka, huevo, huevos, oeuf, french toast,
      genoise, chiffon cake, angel food, sponge cake, eclair, cream puff,
      profiterole, choux, madeleine, financier, dacquoise, divinity, tiramisu,
      clafoutis, yorkshire pudding, quorn, egg foo young, scotch egg,
      croque madame`,
    check: [
      [
        "often made with egg",
        `noodle, wrapper, meatball, meatloaf, mousse, ice cream, gelato, curd,
      batter, tempura, tenkasu, agedama, breaded, waffle, pancake, crepe,
      fritter, latke, crab cake, fish cake, croquette, babka, panettone,
      stollen, biscotti, churro, beignet, linzer, katsu, schnitzel, milanese,
      knish, ice cream sandwich, ${PASTA}, ${WHEAT_NOODLES}`,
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
    not: `eggplant, egg plant, flax egg, chia egg, eggshell, slaw mix, coleslaw mix,
      rice noodle, glass noodle, cellophane noodle, shirataki,
      rice paper wrapper, zucchini noodle, pasta water, pasta sauce,
      scallion white, onion white, leek white, egg cream`,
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
      kataifi, crust, pie dough, pie shell, pizza, dough, egg roll, matzo,
      matzoh, matzah, matza, noodle, couscous, bulgur, bulgar, farro, spelt,
      kamut, einkorn, emmer, durum, semolina, farina, freekeh, seitan,
      triticale, rye, barley, malt, malted, soy sauce, shoyu, teriyaki, hoisin,
      tianmianjiang, tempura, tenkasu, agedama, roux, bechamel, cream of wheat,
      bisquick, cake mix, brownie mix, strudel, streusel, crumble topping,
      tonkatsu sauce, jonnycake mix, cornbread, corn dog, blintz, joconde,
      pancit, sando, hushpuppy, popover, dutch baby, sandwich, boule, batard,
      hoagie, kaiser, melba, crostini, crostata, bruschetta, rusk, zwieback,
      hardtack, piadina, pide, lahmacun, simit, puri, poori, bhatura, kulcha,
      samosa, maida, atta, sooji, suji, rava, bao, baozi, mantou, youtiao,
      katsu, tonkatsu, okonomiyaki, takoyaki, tabbouleh, tabouli, kibbeh,
      triscuit, wheat thin, club cracker, nilla wafer, chips ahoy, fig newton,
      nutter butter, goldfish cracker, goldfish, grape nuts, shredded wheat,
      kit kat, kitkat, twix, malteser, maltesers, whopper candy, jiffy,
      pop tart, stove top, shake n bake, shake and bake, pizzelle, biscotti,
      cannoli, eclair, cream puff, profiterole, choux, churro, beignet,
      funnel cake, tart shell, tartlet, tart dough, galette, cobbler, clafoutis,
      madeleine, genoise, linzer, babka, panettone, pandoro, stollen, kringle,
      kolache, kouign amann, snickerdoodle, whoopie pie, sable cookie, crumpet,
      french toast, yorkshire pudding, knish, schnitzel, milanese, marmite,
      vegemite, tsuyu, mentsuyu, field roast, tofurky, gardein, texas toast,
      tiramisu, strata, bread pudding, calzone, stromboli, quiche, wellington,
      pot pie, ${PASTA}, ${WHEAT_NOODLES}, ${BEER}`,
    check: [
      [
        "may be made with wheat",
        `tortilla, wrapper, taco shell, tortilla chip, batter, breaded, crumb,
      crumble, crisp topping, tostada, empanada, tamale, fritter, falafel,
      hash brown, tater tot, croquette, rice cracker, corn flake, chex,
      rice krispie, cereal, granola, muesli, granola bar, starter, sponge,
      pie, gravy, cheese sauce, latke, shell, cheerio, cheerios,
      cap n crunch, lucky charm, rice a roni, pakora, karaage, nugget,
      fish stick, pudding mix, financier, danish, meringue powder,
      crisp rice, pilaf mix, potato pancake, twizzler, pillsbury, krusteaz,
      betty crocker, duncan hines, burger, meat pie, spring roll,
      summer roll, panade`,
      ],
      [
        "oats often share mills with wheat",
        "oat, oatmeal, oat flour, oat milk",
      ],
      [
        "usually has wheat or barley in it",
        `gochujang, ssamjang, doubanjiang, miso, black bean sauce, oyster sauce,
      curry cube, ponzu, kecap manis, maggi, tamari, soy glaze, unagi sauce,
      eel sauce, worcestershire, barbecue sauce, bbq sauce`,
      ],
      [
        "often stretched with wheat",
        "surimi, imitation crab, sausage, meatball, meatloaf, hot dog, hotdog, veggie burger, asafoetida, hing",
      ],
      [
        "some have wheat or barley malt in them",
        `licorice, candy, ovaltine, brown rice syrup, modified starch,
      brewers yeast`,
      ],
    ],
    not: `rice flour, almond flour, coconut flour, chickpea flour, gram flour,
      corn flour, cornflour, tapioca flour, potato flour, cassava flour,
      sorghum flour, teff flour, millet flour, buckwheat flour, quinoa flour,
      soy flour, mochi flour, masa harina, buckwheat, glutinous rice,
      glutinous rice flour, rice noodle, glass noodle, cellophane noodle,
      sweet potato noodle, shirataki, zucchini noodle, rice vermicelli,
      rice paper, rice paper wrapper, rice cake, corn tortilla, ginger ale,
      ginger beer, root beer, birch beer, pasta sauce, pizza sauce,
      pizza cheese, crab cake seasoning, gingerbread spice, in the shell,
      shell on, shells on, shell removed, shells removed, clam shell,
      crab shell, shrimp shell, lobster shell, oyster shell, mussel shell,
      egg shell, scallop shell, corn taco shell, chocolate shell, magic shell,
      almond cake flour, shells discarded, shells reserved`,
    free: "gluten free, wheat free, gf",
    inside: "flour, bread, wheat, noodle, pasta",
  },
  {
    key: "peanut",
    label: "peanuts",
    named: `peanut, groundnut, goober, monkey nut, arachis, nut, mixed nut, beer nut,
      nut meat, trail mix, reeses, snickers, butterfinger, nutter butter, satay,
      jif, skippy, pb, payday, baby ruth, chick o stick, clark bar, mr goodbar,
      goodbar, nutrageous, whatchamacallit, reeses pieces, cracker jack, maafe,
      mafe, kare kare, peanut m and ms, sate, chikki, nut butter,
      powdered peanut butter`,
    check: [
      [
        "often made with peanuts",
        "mole, pad thai, kung pao, gado gado, dan dan, massaman, enchilada sauce, egg roll",
      ],
      [
        "often made beside peanuts, or with them",
        `candy, candies, nougat, marzipan, chocolate, bittersweet, semisweet,
      semi sweet, morsel, granola, muesli, granola bar, m and m, ice cream,
      sprinkle, sunflower seed, m and ms, mandm, mandms, mnm, mnms, kit kat,
      kitkat, twix, almond joy, heath, skor, rolo, milky way, hershey, nutella,
      toblerone, kinder, crunch bar, ghirardelli, rocky road, justins, larabar,
      kind bar, clif bar, protein bar, chex mix, trail bar, planters, fudge,
      brittle, halva, sesame candy, caramel corn`,
      ],
    ],
    not: `pine nut, brazil nut, macadamia nut, tiger nut, cashew nut, pecan nut,
      hazel nut, nut free, nutmeg, coconut, butternut, chestnut, doughnut,
      donut, walnut, hazelnut, water chestnut, nutritional, nutty, grape nuts,
      pinenut`,
    free: "peanut free, nut free",
    inside: "peanut",
  },
  {
    key: "tree-nut",
    label: "tree nuts",
    named: `almond, walnut, pecan, cashew, pistachio, hazelnut, hazel nut, filbert,
      macadamia, brazil nut, pine nut, pignoli, pignolia, pinon, pinyon,
      heartnut, nut, mixed nut, nut meat, trail mix, praline, marzipan,
      almond paste, nutella, gianduja, frangipane, orgeat, frangelico, nocino,
      dukkah, duqqa, romesco, baklava, amandine, almondine, macaron, joconde,
      pinenut, pine kernel, pinoli, pignola, marcona, almond joy, ferrero,
      rocher, kinder bueno, baci, toblerone, heath, skor, muhammara, disaronno,
      linzer, financier, dacquoise, jordan almond, turtle candy, bear claw,
      nut butter, charoset, gianduia, almond roca`,
    check: [
      [
        "usually made with nuts",
        "pesto, amaretto, amaretti, falernum, nougat, macaroon, biscotti, florentine, korma, mole, mortadella, waldorf, caponata, turron",
      ],
      [
        "often made beside nuts, or with them",
        `candy, candies, chocolate, bittersweet, semisweet, semi sweet, morsel,
      granola, muesli, granola bar, cereal, ice cream, sprinkle, barbecue sauce,
      bbq sauce, m and m, m and ms, mandm, mandms, mnm, mnms, snickers, twix,
      kit kat, kitkat, reeses, payday, kinder, cadbury, hershey, ghirardelli,
      rocky road, justins, larabar, kind bar, clif bar, protein bar, fudge,
      brittle, halva, halvah, trail bar, planters, stollen, panettone, chutney,
      picada, pistou`,
      ],
      [
        "off the FDA's list of tree nuts since 2025, but some people avoid it",
        `coconut, chestnut, beechnut, ginkgo, lychee, lichee, litchi, shea,
      chinquapin, kola nut`,
      ],
    ],
    not: `peanut, groundnut, beer nut, tiger nut, nutmeg, butternut,
      butternut squash, doughnut, donut, water chestnut, nutritional, nutty,
      nutter butter, grape nuts`,
    free: "nut free, tree nut free",
    inside: "almond, walnut, pecan, cashew, pistachio, hazelnut",
  },
  {
    key: "soy",
    label: "soy",
    named: `soy, soya, soybean, soy sauce, shoyu, tamari, tofu, bean curd, aburaage,
      yuba, okara, tempeh, miso, edamame, doenjang, ssamjang, doubanjiang,
      tianmianjiang, black bean sauce, fermented black bean, hoisin, teriyaki,
      ponzu, kecap manis, tvp, textured vegetable protein, unagi sauce,
      eel sauce, yakisoba sauce, tonkatsu sauce, nutella, soy curl, inari,
      atsuage, liquid amino, braggs, impossible burger, impossible meat,
      impossible beef, impossible sausage, boca burger, morningstar, gardein,
      tofurky, soylent, chunjang, tsuyu, mentsuyu, mapo, miso soup,
      soy lecithin, kinako`,
    check: [
      [
        "usually has soy in it",
        `gochujang, oyster sauce, takoyaki sauce, okonomiyaki sauce, maggi,
      worcestershire, bulgogi, char siu, cha siu, veggie burger, curry roux,
      imitation crab, surimi, yakisoba, pad thai, stir fry sauce, sukiyaki, adobo sauce, japchae, bean paste, chashu, lo mein, chow mein,
      ramen, potsticker, dumpling sauce, tonkatsu, sushi`,
      ],
      [
        "often soybean oil, or made with it",
        `vegetable oil, shortening, margarine, mayonnaise, mayo, cooking spray,
      nonstick spray, non stick spray, crisco, pam, earth balance,
      smart balance, country crock, miracle whip, hellmanns, vegenaise,
      veganaise, wesson, bisquick, ritz, ranch, aioli, salad dressing`,
      ],
      [
        "often has soy lecithin in it",
        `chocolate, bittersweet, semisweet, semi sweet, morsel, candy, lecithin,
      sprinkle, bread, bun, breadcrumb, bread crumb, panko, cracker, cookie,
      ice cream, protein powder, ${MILK_CANDY}`,
      ],
      [
        "often stretched with soy",
        "sausage, hot dog, hotdog, meatball, bouillon",
      ],
    ],
    not: `coconut amino, coconut aminos`,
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
      baba ghanoush, simit, rayu, zahtar, tahin, halwa, goma, pasteli, bene seed`,
    check: [
      [
        "usually has sesame in it",
        `falafel, tonkatsu sauce, hoisin, ssamjang, bulgogi, bibimbap,
      gyoza sauce, dumpling sauce, sushi, chili crisp, chile crisp, poke,
      teriyaki, kimbap, gimbap, japchae, dan dan, galbi, kalbi, korean bbq,
      lo mein, fried rice, mapo, chili oil, chile oil, wonton soup, ramen,
      yakiniku, big mac sauce, sukiyaki`,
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
    named: `fish, seafood, salmon, lox, tuna, cod, haddock, halibut, tilapia, trout,
      snapper, swordfish, catfish, whitefish, kingfish, bluefish, monkfish,
      mackerel, sardine, sprat, anchovy, anchovie, herring, kipper, bass,
      flounder, sole fillet, grouper, mahi, perch, pike, pollock, pollack,
      branzino, hake, turbot, sturgeon, barramundi, arctic char, eel, unagi,
      shark, skate wing, caviar, roe, ikura, tobiko, masago, bottarga, baccala,
      bacalao, bonito, katsuobushi, dashi, hanpen, kamaboko, narutomaki,
      chikuwa, oden, fish sauce, nam pla, nuoc mam, nuoc cham, surimi,
      imitation crab, lutefisk, isinglass, bouillabaisse, cioppino, sashimi,
      bream, sea bream, ahi, opah, wahoo, hamachi, yellowtail, kampachi,
      kanpachi, maguro, otoro, chutoro, madai, saba, sanma, dorade, dorado,
      orata, dover sole, lemon sole, petrale sole, john dory, orange roughy,
      rockfish, lingcod, sablefish, walleye, whiting, smelt, pompano, pomfret,
      milkfish, basa, swai, pangasius, bangus, steelhead, cobia, croaker,
      mullet, plaice, tilefish, amberjack, escolar, butterfish, shad, whitebait,
      gravlax, gravadlax, scrod, brandade, tarama, taramasalata, colatura,
      garum, anchoiade, bagna cauda, patis, hondashi, iriko, niboshi, tsuyu,
      mentsuyu, mentaiko, tarako, lomi, gefilte, red mullet, saltfish, salt cod,
      stockfish, fumet, crab stick, ceviche, poke bowl, tuna fish,
      spanish mackerel, bluefin, albacore, skipjack, corvina, trevally, robalo,
      pescado`,
    check: [
      [
        "usually has anchovy or fish in it",
        `worcestershire, caesar, puttanesca, tapenade, green goddess, furikake,
      kimchi, sushi, poke, bloody mary mix, tonkatsu sauce, takoyaki sauce,
      okonomiyaki sauce, takoyaki, ramen broth, remoulade, xo sauce, pad thai,
      gentlemans relish, sole, nigiri, maki, chirashi, tataki, crudo, ponzu,
      miso soup, okonomiyaki, agedashi, laksa, tom yum, som tam, larb, banh mi,
      salsa verde, pissaladiere, nicoise, udon, soba, sukiyaki, padaek, prahok`,
      ],
      [
        "some brands have anchovy in them",
        "barbecue sauce, bbq sauce, steak sauce",
      ],
    ],
    not: `shellfish, crayfish, crawfish, cuttlefish, swedish fish, goldfish,
      fish out, pike place, bass ale, goldfish cracker, bass pro, fish free`,
    free: "fish free, vegan, vegetarian, plant based",
    inside: "fish, anchov, salmon",
  },
  {
    key: "shellfish",
    label: "shellfish",
    named: `shellfish, seafood, shrimp, prawn, crab, crabmeat, lobster, crawfish,
      crayfish, crawdad, langoustine, langouste, scampi, krill, scallop, clam,
      clamato, littleneck, quahog, mussel, oyster, oyster sauce, squid,
      calamari, octopus, cuttlefish, abalone, conch, snail, escargot, cockle,
      whelk, periwinkle, sea urchin, uni, geoduck, belacan, xo sauce, takoyaki,
      bouillabaisse, cioppino, jambalaya, gumbo, paella, camaron, camarones,
      gamba, gambas, ebi, amaebi, langostino, langosta, cherrystone,
      steamer clam, limpet, winkle, coquille, moules, pulpo, tako, chipirones,
      etouffee, bagoong, terasi, trassi, shrimp paste, har gow, sea cucumber,
      crab stick, seafood boil, crab rangoon, barnacle, percebes, sea snail,
      tom yum, laksa, mariscos, marisco`,
    check: [
      [
        "usually has shrimp in it",
        "kimchi, curry paste, sambal, pad thai, shumai, wonton, spring roll, summer roll",
      ],
      [
        "often has real shellfish in it",
        `surimi, imitation crab, fish stock, fish broth, sushi, crab boil,
      seafood seasoning, chowder, ceviche, pho, kani, kare kare, som tam,
      lumpia, siu mai, shu mai, siomai, dumpling, potsticker, okonomiyaki,
      xiao long bao, bisque, california roll, egg roll, nam prik`,
      ],
    ],
    not: `oyster mushroom, king oyster, king oyster mushroom, oyster cracker,
      lobster mushroom, crab apple, crabapple, scalloped, clamshell,
      crab cake seasoning, soup bone`,
    free: "shellfish free, vegan, vegetarian, plant based",
    inside: "shrimp, prawn, crab, lobster, clam",
  },
  {
    key: "meat",
    label: "meat",
    named: `meat, beef, chicken, turkey, pork, ham, bacon, lamb, mutton, veal, duck,
      goose, venison, bison, rabbit, quail, hen, poultry, sausage, chorizo,
      salami, pepperoni, bologna, hot dog, hotdog, frankfurter, kielbasa,
      linguica, andouille, meatball, meatloaf, hamburger, hambagu, steak,
      brisket, short rib, spare rib, sparerib, back rib, baby back, prime rib,
      rib eye, ribeye, rib roast, rib chop, sirloin, tenderloin, chuck, flank,
      oxtail, shank, hock, liver, pate, foie gras, giblet, neck bone,
      bone marrow, bone broth, lard, tallow, suet, schmaltz, dripping, gelatin,
      gelatine, jello, demi glace, consomme, jerky, pastrami, corned beef,
      barbacoa, birria, bolognese, drumstick, drummie, thigh, wing, pulled pork,
      roast beef, cutlet, knox, wagyu, angus, bresaola, biltong, carne, machaca,
      ropa vieja, lengua, tripe, menudo, sweetbreads, gizzard, squab, pheasant,
      partridge, guinea fowl, cornish hen, capon, ostrich, elk, moose, boar,
      goat, gyro, shawarma, kofta, kefta, doner, yakitori, bulgogi, galbi,
      kalbi, tri tip, hanger steak, filet mignon, porterhouse, t bone,
      ground round, osso buco, aspic, bovril, wurst, knackwurst, knockwurst,
      beef frank, cocktail frank, wiener, corndog, corn dog, sloppy joe,
      pepper steak, chateaubriand, pollo, poulet, boeuf, cordon bleu,
      tandoori chicken, lunch meat, deli meat, cold cut, charcuterie,
      cured meat, burger blend, soujouk, sujuk, merguez, kebab meat,
      ${PORK_NAMES}`,
    check: [
      [
        "usually made from meat unless it says vegetable",
        "broth, stock, bouillon, gravy, au jus, ramen broth, soup, better than bouillon, french onion",
      ],
      [
        "usually has gelatin in it, which is made from animals",
        `marshmallow, gummy, gummi, fluff, candy corn, mellowcreme, panna cotta,
      mousse, frosted cereal, haribo, starburst, peeps, jell o, lucky charm,
      frosted mini wheat, gummi bear, gummy bear, cool whip lite,
      rice krispie treat, panna`,
      ],
      [
        "often made with lard, or with meat",
        `refried bean, baked bean, mincemeat, dumpling, gyoza, shumai, wonton,
      ravioli, tortellini, egg roll, spring roll, tamale, stuffing, chili,
      ragu, burger, patty, breast, rib, bone, schnitzel, katsu, kebab,
      souvlaki, picadillo, pozole, posole, tartare, wellington, pot pie,
      shepherds pie, cottage pie, taco filling, potsticker, jiaozi, shu mai,
      siu mai, siomai, mandu, momo, bao, lumpia, empanada, samosa, pierogi,
      pelmeni, kidney, tongue, collard green, pho, slider, sub sandwich,
      muffuletta, lomo`,
      ],
      [
        "some brands have meat stock in them",
        `curry roux, curry cube, onion soup mix, knorr, oxo, rice a roni,
      stove top, ramen seasoning`,
      ],
    ],
    not: `vegetable broth, vegetable stock, veggie broth, veggie stock,
      vegetable bouillon, mushroom broth, mushroom stock, corn stock,
      kombu dashi, beefsteak tomato, beef tomato, celery rib, rib celery,
      rib of celery, celery stalk rib, cauliflower steak, cabbage steak,
      hamburger bun, burger bun, hot dog bun, hotdog bun, slider bun,
      hamburger dill, poultry seasoning, steak seasoning, montreal steak,
      wild turkey, grey goose, chili powder, chili flake, chili pepper,
      chili oil, chili crisp, chili garlic, chili garlic sauce, chili sauce,
      chili bean paste, chili paste, chili lime, sweet chili, red chili,
      green chili, thai chili, dried chili, chili flakes, coconut meat,
      nut meat, crab meat, lobster meat, duck sauce, bone dry, herring bone,
      ancho chili, chipotle chili, chili threads, chili pod, stewed tomato,
      birds eye chili, kashmiri chili, chili in adobo, kidney bean, goat cheese,
      goat milk, goats cheese, goats milk, goat butter, beyond burger,
      black bean burger, veggie burger, impossible burger, boca burger,
      chili crunch, chili onion crunch, ribs celery`,
    free: "vegan, vegetarian, veggie, meatless, plant based",
    inside: "beef, chicken, sausage",
  },
  {
    key: "pork",
    label: "pork",
    named: `pork, ham, bacon, lard, pig, tonkatsu, katsu sando, pulled pork, ham hock,
      salt pork, ${PORK_NAMES}`,
    check: [
      [
        "usually pork unless it says otherwise",
        `sausage, chorizo, salami, pepperoni, kielbasa, linguica, andouille,
      hot dog, hotdog, frankfurter, bologna, spare rib, sparerib, baby back,
      back rib, rib, meatball, meatloaf, dumpling, gyoza, shumai, wonton,
      egg roll, ground meat, burger blend, hambagu, bolognese, ragu, patty,
      wurst, knackwurst, knockwurst, beef frank, cocktail frank, wiener,
      corn dog, corndog, charcuterie, cured meat, cold cut, deli meat,
      lunch meat, schnitzel, katsu, hock, shoulder roast, butt, lomo,
      rib tip, bao, siu mai, shu mai, siomai, mandu, xiao long bao, jiaozi,
      potsticker, lumpia, sub sandwich, muffuletta, meat sauce, meatballs,
      sloppy joe, pozole, posole, gumbo, jambalaya, pepperoni pizza,
      crispy skin`,
      ],
      [
        "often made with lard or pork",
        `refried bean, baked bean, tamale, ramen broth, ramen, collard green,
      dripping`,
      ],
      [
        "gelatin is often made from pork",
        `gelatin, gelatine, jello, knox, marshmallow, gummy, gummi, fluff,
      candy corn, mellowcreme, panna cotta, haribo, starburst, peeps, jell o,
      lucky charm, frosted mini wheat, gummi bear, gummy bear,
      rice krispie treat, aspic, panna`,
      ],
    ],
    not: `celery rib, rib celery, rib of celery, beef rib, beef short rib,
      beef back rib, short rib, prime rib, rib eye, rib roast, turkey bacon,
      beef bacon, turkey ham, coconut bacon, tonkatsu sauce, chicken meatball,
      turkey meatball, hamburger, hamburger bun`,
    free: "pork free, halal, vegan, vegetarian, plant based, veggie, meatless",
    inside: "pork, bacon",
  },
  {
    key: "alcohol",
    label: "alcohol",
    named: `wine, hard cider, vodka, gin, rum, tequila, mezcal, whiskey, whisky,
      bourbon, scotch, islay, single malt, brandy, cognac, armagnac, calvados,
      pisco, cachaca, aquavit, absinthe, herbsaint, pastis, ouzo, arak, grappa,
      kirsch, vermouth, aperol, campari, contratto, cocchi, lillet, chartreuse,
      amaro, fernet, galliano, benedictine, liqueur, liquor, cointreau,
      triple sec, grand marnier, curacao, kahlua, amaretto, limoncello, baileys,
      irish cream, rumchata, frangelico, sambuca, st germain, creme de,
      creme de cacao, creme de cassis, creme de menthe, creme de violette,
      creme de mure, cassis, schnapps, pimms, sherry, port wine, tawny port,
      ruby port, madeira, maderia, marsala, sake, junmai, ginjo, mirin, soju,
      shaoxing, prosecco, champagne, cava, cremant, cabernet, sauvignon,
      chardonnay, merlot, riesling, pinot, rose wine, burgundy, chianti,
      falernum, bitters, angostura, peychauds, blanco tequila, reposado,
      overproof, everclear, moonshine, sangria, blue curacao, alcohol,
      jack daniels, jim beam, makers mark, bulleit, jameson, jamesons, hennessy,
      courvoisier, remy martin, bacardi, captain morgan, malibu, don julio,
      patron, espolon, casamigos, titos, absolut, smirnoff, grey goose,
      ketel one, belvedere, tanqueray, beefeater, bombay sapphire, hendricks,
      wild turkey, disaronno, chambord, drambuie, jagermeister,
      southern comfort, midori, tia maria, goldschlager, fireball, pernod,
      ricard, suze, cynar, averna, montenegro, luxardo, maraschino liqueur,
      domaine de canton, strega, genepy, heering, dubonnet, byrrh, punt e mes,
      carpano, noilly prat, zinfandel, malbec, syrah, shiraz, grenache,
      tempranillo, rioja, gewurztraminer, gruner veltliner, moscato, lambrusco,
      vinho verde, beaujolais, bordeaux, chablis, sancerre, viognier, barolo,
      spumante, baijiu, shochu, umeshu, makgeolli, slivovitz, rakia, eau de vie,
      applejack, hard seltzer, white claw, mead, genever, advocaat,
      cooking sherry, vin santo, aguardiente, bailey, creme de framboise,
      sloe gin, hard lemonade, ${BEER}`,
    check: [
      [
        "made with alcohol, in small amounts",
        "vanilla extract, almond extract, peppermint extract, lemon extract, orange extract, rum extract, extract, vanilla, dijon, tiramisu",
      ],
      [
        "may be the alcoholic kind",
        `aperitif, spirit, cider, shrub, punch, kombucha, port, rye, nog,
      eggnog, fondue, trifle, sabayon, zabaglione, zabaione, beurre blanc`,
      ],
    ],
    not: `wine vinegar, red wine vinegar, white wine vinegar, rice wine vinegar,
      sherry vinegar, champagne vinegar, cider vinegar, apple cider vinegar,
      apple cider, sweet cider, malt vinegar, ginger ale, ginger beer,
      root beer, birch beer, champagne mango, scotch bonnet, vanilla bean,
      vanilla ice cream, vanilla yogurt, vanilla wafer, vanilla pudding,
      malt extract, yeast extract, meat extract, french vanilla, beer nut,
      rye bread, rye flour, rye cracker, rye crisp, rye toast, dark rye,
      light rye, whole rye, port salut, maraschino cherry, bourbon vanilla`,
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
    words: `see note, see recipe, recipe below, of choice, of your choice,
      your choice, your favorite, your favourite, topping, filling, mix in,
      add in, any extra, whatever you like, anything else you like, fixings,
      condiment`,
    keys: AVOID_KINDS.map(({ key }) => key),
  },
  {
    why: "bottled or mixed: its label says what is in it",
    words: `sauce, dressing, vinaigrette, marinade, seasoning, seasoning mix,
      spice mix, mix, rub, glaze, salsa, dip, spread, relish, chutney,
      curry paste, paste, kimchi, soup, bbq, barbecue, tare`,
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
      breadcrumb, bread crumb, panko, wafer, pillsbury, betty crocker,
      duncan hines, jiffy, krusteaz, bisquick`,
    keys: ["milk", "egg", "peanut", "tree-nut", "soy", "sesame"],
  },
];

/** Label foods that are plain enough to read as written. */
export const PLAIN_FOODS = `tomato paste, tomato sauce, applesauce, apple sauce, hot sauce, tabasco,
      cranberry sauce, soy sauce, fish sauce, garlic paste, ginger paste,
      vanilla bean paste, miso paste, tamarind paste, anchovy paste,
      almond paste, sesame paste, mix well, old fashioned rolled oat,
      mix together`;

/**
 * Ordinary words a letter away from a listed one, or with one inside: mustard
 * is no custard.
 */
export const ORDINARY_WORDS = `mustard, cherry, masala, reggiano, melted, salted, cracked, rather, cannellini,
      saline, salting, polish, button, bitter, better, dipping, ripping, nonino,
      heering, veggie, melting, smelted, mashed, crackle, sliced, dredged,
      roller, tossed, shelled, pressed, rested, crusted, crusty, toasted,
      sprint, whisked, granular, scalloped, whitish, floured`;

/** Kitchen things named for a food: never the food, whoever is asking. */
export const TOOLS = `cake pan, cake tin, cake stand, cake tester, cake board, muffin tin,
      muffin cup, muffin pan, muffin liner, cupcake liner, cookie sheet,
      cookie cutter, cookie scoop, cookie press, bread knife, bread machine,
      bread pan, bread board, pie dish, pie plate, pie pan, pie tin, pie weight,
      pizza stone, pizza peel, pizza cutter, pizza pan, pastry brush,
      pastry bag, pastry cutter, pastry blender, pastry tip, pastry wheel,
      waffle iron, waffle maker, dough hook, dough scraper, dough cutter,
      pasta machine, pasta maker, pasta roller, pasta pot, candy thermometer,
      meat thermometer, meat mallet, meat grinder, steak knife, egg timer,
      egg slicer, egg beater attachment, butter knife, butter dish,
      milk frother, cheese grater, cheese knife, cheesecloth, cheese cloth,
      ice cream scoop, ice cream maker, ice cream machine, fish spatula,
      fish turner, clam knife, oyster knife, soup pot, soup bowl, soup spoon,
      stock pot, sauce pan, wine glass, champagne flute, champagne glass,
      beer mug, sandwich bag, nut milk bag`;
