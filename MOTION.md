# Clipverse Motion Studio

De voorbeeldfilm opent met Sarah zonder achtergrondmuziek. Open de oude tijdlijn voor eerder opgeslagen Heart-projecten. Daar kun je de muziek aanzetten. Gebruik voor Sarah de stemcode af_sarah en geef motion-score.py de optie --voice-only. Die maakt Mix.wav met uitsluitend de vertelstem. Sla dan de stap met moonlight.py over.

Het script scripts/moonlight.py neemt het pad van de productiemap met Speech.wav en timing.json als argument. Draai het na motion-score.py en vóór de render. Het vervangt Music.wav en Mix.wav met de rustige muziek voor de 23 scènes van The Night Shift.

Open Motion Studio vanuit de navigatie. De lokale voorbeeldfilm The Night Shift bestaat uit 23 fragmenten. Kies een fragment, wijzig het beeld, de schermtekst, de accentkleur of het woord met nadruk. Speel de scène af. Bewaar je veranderingen via Project opslaan. Open het JSON-bestand later via Project openen.

De tijdlijn blijft in deze versie gelijk. Een nieuwe tekst verandert de bestaande stem en getekende labels op de objecten niet. Een eigen audiomix wordt alleen in de huidige spelersessie geladen. De schermtekst wordt binnen elke zin verdeeld op basis van woordlengte.

## Lokale productie

Gebruik een aparte productiemap. De hulpscripts overschrijven uitvoer met dezelfde naam. De scripts zijn los van de browser te gebruiken. Het scherm zelf exporteert projectbestanden.

1. Zet een array van tekstfragmenten in script.json. Elk fragment heeft scene, text en focus. De optionele sleutel spoken geeft een uitspraakvariant. Voor deze pilot hebben de geluidseffecten en timing een vaste volgorde van 23 fragmenten. Gebruik de volgorde uit public/motion/example.js.
2. Voer vanuit de Clipverse-map `node scripts/motion-voice.mjs PRODUCTIEMAP KOKOROMAP af_heart` uit. KOKOROMAP is een afzonderlijke npm-map met kokoro-js 1.2.1. De eerste keer worden modelbestanden opgehaald. Een extra argument met een index vanaf nul vervangt één stemfragment.
3. Voer in de productiemap met Python en NumPy het script motion-score.py uit. Dit maakt de muziek, de stemmix, Mix.wav en scenes.json. Gebruik een eigen Mix.wav met dezelfde lengte om een andere geluidsband te renderen.
4. Gebruik in Clipverse `node scripts/motion-render.cjs PRODUCTIEMAP` voor de film of `node scripts/motion-render.cjs PRODUCTIEMAP PROJECTBESTAND.json` voor de bewerkte versie. De renderer gebruikt de lokale FFmpeg-installatie, Edge en playwright-core uit test-output/ui-tools. Controleer het bestand na afloop.

Voor een nieuwe animatie voeg je een tekenroutine toe in public/motion/engine.js en een overeenkomstige naam in public/motion/studio.js. De renderer en de browser gebruiken dezelfde tekenfunctie.
