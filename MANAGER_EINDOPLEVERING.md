# CLIPVERSE — manager-eindoplevering

Datum: 12 december 2026

## Eindstatus

Opgeleverd is een werkende lokale verticale slice voor geautoriseerde videobestanden. De keten is geen simulatie: video wordt lokaal geüpload, met FFmpeg gedecodeerd, met echte audio-/beeldsignalen en optionele lokale Whisper/MiniLM-inferentie geanalyseerd, waarna verticale MP4-clips worden gerenderd en via de browser gedownload.

De volledige oorspronkelijke opdracht is niet afgerond. Livestream-URL-ingest, Twitch/YouTube-watchlists, rolling buffer, chatanalyse, reconnect, gezichtsvolging en automatische publicatie zijn bewust niet als gereed gemeld. Zie de beperkingen in [README.md](README.md).

## Wat is gecontroleerd

- `npm.cmd test`: 6/6 tests geslaagd.
- `node test/e2e.js`: geslaagd op de lokale Apollo/NASA-fixture (`test-output/apollo.webm`, 57,09 s, 960×540, audio aanwezig).
- E2E-analyse: 12,376 s; totale upload/analyse/renderketen: 17,575 s in deze run.
- Er zijn 4 kandidaten gevonden met scores 72, 50, 41 en 26.
- Alle exports zijn 1080×1920 H.264/AAC MP4 en decodeerden zonder FFmpeg-fout.
- Getest: upload, analyse, scorecomponenten, overlapfilter, ongeldige trimafwijzing, captioncorrectie, revisieverhoging, verouderde downloadblokkade, herexport, download en afwijkende Origin-blokkade.
- Highlight accuracy en subtitle-WER zijn niet gemeten: er is geen gelabelde referentieset/transcript beschikbaar.

De reproduceerbare JSON-uitkomst staat in [test-output/e2e.json](test-output/e2e.json). De ASR-run en eerder gemeten resultaten staan in `test-output/e2e-asr.json` en worden toegelicht in [TESTER_CLIPVERSE.md](TESTER_CLIPVERSE.md).

## Startgids

Vereist: Windows x64 en Node.js 24 of hoger. Dubbelklik op [start-clipverse.cmd](start-clipverse.cmd), of voer in PowerShell uit:

```powershell
npm.cmd ci --ignore-scripts
node scripts/setup.js
npm.cmd start
```

Open daarna `http://127.0.0.1:3210`. Importeer een geautoriseerd lokaal videobestand, leg de rechtenstatus vast, kies taal/duur/drempel en start de analyse. Bekijk de kandidaat, open de editor voor tijd/caption/layout/review, exporteer opnieuw en download de actuele MP4.

De setup downloadt alleen de vastgezette FFmpeg-binary en controleert SHA-256; er wordt geen gedownload installatiescript uitgevoerd. Modellen worden bij de eerste ASR-run lokaal gecachet. De app luistert uitsluitend op loopback.

## Bestanden en bronnen

- [README.md](README.md): installatie, gebruik, werking en beperkingen.
- [DEVELOPER_OPLEVERING.md](DEVELOPER_OPLEVERING.md): architectuur, SQLite-schema, roadmap, kosten en hardwareprofielen.
- [ANALIST_ONDERZOEK_CLIPVERSE.md](ANALIST_ONDERZOEK_CLIPVERSE.md): geverifieerd bronnenonderzoek en repositoryvergelijking.
- [DESIGNER_CLIPVERSE.md](DESIGNER_CLIPVERSE.md): UI-ontwerp en acceptatiescenario's.
- [TESTER_CLIPVERSE.md](TESTER_CLIPVERSE.md): testverslag en kwaliteitsbeperkingen.
- `server.js`, `lib/media.js`, `lib/semantic.js`: backend, media-analyse en lokale semantiek.
- `public/`: dashboard en review-editor.
- `data/`: SQLite, lokale modellen, FFmpeg en testuitvoer.

## Besluiten en beperkingen

De huidige score is uitlegbaar maar ongekalibreerd: audioverandering, beeldverandering en — wanneer ingeschakeld — transcriptsemantiek worden gewogen. Dit is geen bewezen viraliteitsvoorspeller. Whisper tiny kan op de testbron herhalingen produceren; transcripties en clipgrenzen moeten daarom worden gereviewd.

Hardware is in deze beheerde sessie niet betrouwbaar uitleesbaar: Windows CIM gaf `Access denied`. Er is daarom geen specifieke GPU- of RAM-aanbeveling als feitelijke machine-eigenschap vastgelegd. De implementatie gebruikt een CPU-veilige lokale baseline; zie de hardwareprofielen in de ontwikkeloplevering.

Er zijn geen accounts gekoppeld, geen sociale platformen benaderd en niets gepubliceerd. Rechtenregistratie in de app is administratief en vervangt geen toestemming of juridische beoordeling.

## Resterende roadmap

1. Gelabelde NL/EN-testset toevoegen en accuracy/WER/duplicaatmeting uitvoeren.
2. Queue-resume, opslaglimiet en resourcebewaking toevoegen.
3. Geautoriseerde Twitch/YouTube-ingest met rolling buffer en reconnect ontwerpen/testen.
4. Chat-, face-tracking-, layout- en kwaliteitscontrolemodules toevoegen.
5. Pas daarna officiële OAuth-publicatie als afzonderlijk, uitgeschakeld uitbreidpunt bouwen.
