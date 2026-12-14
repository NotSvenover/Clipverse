# Testerbijdrage — CLIPVERSE

Datum: 12 december 2026. Getest in de gedeelde projectmap op Windows, met de aanwezige lokale dependencies en testfixture. Dit verslag scheidt uitgevoerde controles van voorgestelde vervolgtests.

## Uitgevoerde tests

| Test | Resultaat | Reikwijdte |
|---|---|---|
| `npm.cmd test` | Geslaagd: 6 tests, 0 fouten | Unit-tests voor stilte, PCM-audiofeatures, frameverschil, kandidaatselectie/context, overlap, semantisch signaal en captionescaping. `npm test` kon in PowerShell niet starten doordat `npm.ps1` door de uitvoeringspolicy wordt geblokkeerd; de Windows-wrapper `npm.cmd` werkte. |
| `node test/e2e.js --asr` | Geslaagd, exitcode 0; 22,625 s totaal | Echte lokale fixture `test-output/apollo.webm` (4.760.119 bytes, 57,09 s, 960×540, audio). Upload, analyse met ASR, clipgeneratie, overlapfilter, verticale export, FFmpeg-decode, ongeldige trimafwijzing, vreemde Origin-afwijzing, captionbewerking, revisieverhoging, verouderde downloadafwijzing, herexport en download. |
| Exportmedia | Geslaagd volgens script en FFprobe | Twee MP4-clips, 1080×1920, met audio. Duur 33,00 s en 23,12 s. Beide zijn succesvol door FFmpeg als invoer voor decodecontrole verwerkt. |

De herhaalde ASR-tekst in kandidaat 2 (“I think that's a question” driemaal) bevestigt een inhoudelijk kwaliteitsprobleem op deze fixture. De semantische match was laag (29 en 37); de scores waren 53/100 en 39/100. Dit ondersteunt geen claim van bewezen highlightnauwkeurigheid of viraliteit. De test bewaart de nieuwe run in `test-output/e2e-asr.json` en voegt lokale bron-/cliprecords en exports toe aan `data/`.

## Voorgestelde tests — niet uitgevoerd

- Beoordeel precisie/recall en rangorde op een door mensen gelabelde set highlights, meerdere streamgenres en zowel Nederlands als Engels.
- Meet transcript-WER met referentietranscripten en controleer woordniveau-timing, interpunctie, namen en caption-synchronisatie handmatig.
- Test contextbehoud, zinsafkapping, stiltes, zeer korte clips, media zonder audio, variabele framerate, corrupte/truncated bestanden en diverse codecs/resoluties.
- Test grotere bestanden, schijfruimte-uitputting, gelijktijdige jobs, procesherstart tijdens analyse/export en herstel van achtergelaten tijdelijke bestanden.
- Voer gerichte beveiligingstests uit op uploadlimieten, bestandstype-inhoud, padnamen, opgeslagen XSS in captions/metadata en grensgevallen rond clip-ID's.
- Voer visuele kwaliteitsbeoordeling uit op volledige exportvideo's, safe zones, leesbaarheid, cropkwaliteit, audio-loudness en A/V-synchronisatie; de E2E-test valideert voornamelijk decodeerbaarheid en afmetingen.
- Verifieer rechten/bronregistratie en de juridische geschiktheid van concrete testmedia voor distributie afzonderlijk. De technische NASA-test is geen commerciële rechtenvrijgave.

## Beperkingen en correcties

- Er is geen fout in de bestaande tests aangetroffen; daarom is geen productcode gewijzigd.
- E2E-resultaat is één run met reeds lokaal beschikbare modellen en fixture, geen representatieve performancebenchmark.
- Highlightkwaliteit, subtitle-WER, gebruiksvriendelijkheid, GPU-prestaties, streaminvoer, monitoring, chat, tracking en monetisatiegeschiktheid zijn niet gevalideerd.
- De analyse slaagde technisch, maar genereerde op deze informatieve Apollo-video clips met lage scores en ASR-herhaling. Behandel automatische selectie als reviewkandidaten; claims over betrouwbare virale detectie zijn op basis van deze test niet gerechtvaardigd.
