# CLIPVERSE · korte video bewerken

Gebruik Home of Clips maken. Plak de gedeelde tekst, controleer desgewenst het platformvoorbeeld en kies **Bewerken**. Je kunt ook een eigen bestand kiezen of slepen. Een platformvoorbeeld geeft geen bewerkingsrechten. Gebruik alleen materiaal dat je mag aanpassen.

Zodra de lokale video beschikbaar is, opent de editor met het hele fragment van 1 tot en met 180 seconden. Voor langere bronnen kies je een bereik of automatische hoogtepunten. Eerder geopend materiaal biedt **Verder bewerken** en **Nieuwe versie**. Via Bibliotheek → Projecten kun je de bron opnieuw kiezen. Alle versies blijven bereikbaar onder Clips.

Bij problemen met beeld of geluid maakt **Afspeelkopie** een lokale H.264/AAC-versie voor de speler. Het originele bestand blijft de exportbron. Gebruik Rendercontrole voor de exacte uitsnede, ondertitels en audiobewerking. Kies bij Export en kleur het bronformaat om de oorspronkelijke verhouding te bewaren.

## Watermerk

Open Watermerk in de editor. Controleer of de juiste bron geselecteerd is. Verplaats het gebied en leg op verschillende afspeelposities keyframes vast. Herstel kan zichtbare vlekken geven. Een eigen PNG of gebruikersnaam heeft een aparte begin- en eindtijd. Render de controlepreview en vergelijk op dezelfde tijd. Met **Open kopie in montage** maak je een afzonderlijke bron. Een bestaande montage wordt overgenomen wanneer de geselecteerde bron overeenkomt en alle tijdcodes passen. Open een eerdere watermerkkopie opnieuw in Watermerk om de onderliggende bewerkingen en eigen logolaag aan te passen. De oorspronkelijke bron blijft bestaan.

## Testen met tijdelijke gegevens

De tests gebruiken eigen mappen in test-output. De DOM-test gebruikt linkedom en de optionele browsertest gebruikt playwright-core met lokaal geïnstalleerde Edge. De hulpmiddelen staan in test-output/ui-tools. Op een verse checkout zijn deze testafhankelijkheden afzonderlijk nodig.

```powershell
node --test --test-isolation=none test/*.test.js
py.exe -3 -B -m unittest discover -s test -p public_ingest_test.py
node test/discovery-watermark-e2e.js
node test/discovery-watermark-dom.js test-output/ui-tools/node_modules/linkedom
node test/editor-e2e.js --dom=test-output/ui-tools/node_modules/linkedom
node test/breaks-layout.js
node test/breaks-e2e.js
```

De end-to-endtests gebruiken gegenereerd testbeeld met geluid en gesimuleerde platformantwoorden. De optionele opdracht `node test/quick-browser.js` vereist dat Edge mag starten. In deze omgeving werd die start geblokkeerd. De DOM-test simuleert spelers en controleert geen pixels. FFmpeg controleert de echte videobestanden afzonderlijk.

## Platformcontrole

Voor de [YouTube Short](https://www.youtube.com/shorts/_JUlWtSCNbs) en [TikTok-post](https://www.tiktok.com/@zachking/video/6768504823336815877) uit de lokale voorbeeldlijst zijn alleen openbare metadata en formaatlijsten opgevraagd. De opgegeven duur was respectievelijk 26 en 18 seconden. Dit bewijst geen downloadtoestemming. De downloader gebruikt voor deze platforms HTTPS en een lijst toegestane providerdomeinen. Een onbekende CDN-host of ontbrekende TikTok-downloadvariant kan de import verhinderen. Gebruik dan een eigen bestand.

Start de lokale studio na afloop van lopende taken opnieuw om de gewijzigde servercode te laden. Ververs vervolgens de pagina.
