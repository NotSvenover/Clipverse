# Developer — CLIPVERSE technische oplevering

Datum: 12 december 2026. Scope: implementatie, lokale installatie en ontwikkelaarstests. De rollen Analist, Designer, Tester en Manager behouden hun eigen bijdragen. Dit verslag vervangt geen onafhankelijke acceptatietest.

## Onderzochte keuzes en stack

Eerst zijn de bestaande onderzoeks-/ontwerpbijdragen gelezen en CPU/RAM gecontroleerd. De oorspronkelijke Python/faster-whisper-aanbeveling is voor deze eerste slice aangepast: Python ontbreekt, Node is aanwezig. De [officiële Node-audiohandleiding van Transformers.js](https://huggingface.co/docs/transformers.js/en/guides/node-audio-processing) bevestigt lokale Whisper-inferentie op PCM. [FFmpeg-filterdocumentatie](https://ffmpeg.org/ffmpeg-filters.html) onderbouwt scale/crop/pad, ASS-captions en loudnorm. De keuze is vervolgens in echte verwerking getest.

| Component | Selectie en verificatie | Licentie / beperking |
|---|---|---|
| Node.js + Express | Node 24.20.0 beschikbaar; Express 5.3.0 lokaal geïnstalleerd; geen frontendbuild nodig | Node en Express hebben eigen notices in pakketten; dependencies via lockfile |
| SQLite | `node:sqlite` DatabaseSync daadwerkelijk getest; ingebouwd, geen database-installatie | SQLite-opslag lokaal; eenvoudig JSON-recordschema |
| [Transformers.js](https://github.com/huggingface/transformers.js) | Versie 4.3.2 geïnstalleerd; import, CPU-runtime en twee modellen daadwerkelijk uitgevoerd | [Apache-2.0](https://github.com/huggingface/transformers.js/blob/main/LICENSE); niet verwarren met licenties van modelgewichten |
| [Whisper tiny ONNX](https://huggingface.co/onnx-community/whisper-tiny) | Meertalige q8-CPU-inferentie op echte audio uitgevoerd, segmenttijden opgeslagen | [Oorspronkelijke modelcard](https://huggingface.co/openai/whisper-tiny/blob/main/README.md) vermeldt Apache-2.0. De bestaande Analist-tabel noemt MIT voor upstream Whisper: dit is geen volledige licentieanalyse van deze ONNX-distributie. Model/export/notices vóór distributie apart controleren |
| [Meertalig MiniLM ONNX](https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2) | Embeddings van transcriptcontext en vijf redactionele beschrijvingen; cosinus en tekst worden opgeslagen | [Basis-modelcard](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2/blob/main/README.md): Apache-2.0, NL/EN opgenomen. Semantische zoekfunctie, geen gevalideerde humor- of viraliteitsdetector |
| [ffmpeg-static release b6.1.1](https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1) | Windows x64-binary 6.1.1, libass en libx264 daadwerkelijk getest. Eigen downloader, vaste SHA-256 | GPLv3-build; licentie en distributie-informatie onder `data/tools`. Niet nieuwste upstream; productie vraagt updatebeleid en distributiecontrole |

Voor de bredere repositoryvergelijking, commerciële oplossingen, rechten en platformonderzoek: `ANALIST_ONDERZOEK_CLIPVERSE.md`. Dit ontwikkelaarsdeel heeft niet alle onderhoudsclaims daarin opnieuw geverifieerd. De implementatie kopieert geen clippingrepositorycode.

## Werkelijke architectuur

```mermaid
flowchart LR
  UI[Lokale browserstudio] --> API[Express op 127.0.0.1:3210]
  API --> DB[(SQLite records)]
  API --> UP[Lokale media-import + rechten + hash]
  API --> Q[Enkele achtergrondwachtrij]
  UP --> Q
  Q --> FF[FFmpeg audio en frame decode]
  FF --> A[RMS en audioverandering]
  FF --> V[Frameverschil per seconde]
  FF --> W[Lokale Whisper tiny transcriptie]
  W --> S[MiniLM transcriptcontext]
  A --> H[Kandidaten + context + overlapfilter]
  V --> H
  S --> H
  H --> R[FFmpeg verticale MP4 + ASS + loudnorm]
  R --> QC[Resolutie en duur controleren]
  QC --> L[Bibliotheek + echte preview + download]
  L --> E[Trim / caption / layout / review revisie]
  E --> Q
```

Dit zijn conventionele services in één Node-proces, geen onafhankelijke autonome LLM-agents. Dashboardrollen komen uit echte taakevents. Inference is lokaal; downloads betreffen dependencies en gewichten. Er zijn geen betaalde API-calls, accounts of publicatiefuncties.

## Database — geïmplementeerd schema

```sql
PRAGMA journal_mode=WAL;
CREATE TABLE records (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  body TEXT NOT NULL
);
```

| `kind` | JSON-gegevens |
|---|---|
| `source` | id, intern bestandspad, naam, aanmaakdatum, rechtenstatus, rechthebbende, toelichting, SHA-256, media-duur/resolutie/audio, transcript, transcriptwaarschuwingen |
| `job` | id, sourceId, status, stage, progress indien gemeten, timestamps, events, clipIds, foutmelding, gemeten analysetijd |
| `clip` | id, sourceId, start/eind, peak, score, componenten, onderbouwing/semantic-evidence, captions, ontbrekende modaliteiten, waarschuwingen, revision, review, layout, kleur, uitvoerbestand/revisie/QC/rendertijd |

Relaties worden door de applicatie bewaakt; geen relationele foreign keys tussen JSON-documenten. Toekomstige migratie: genormaliseerde `sources`, `permissions`, `jobs`, `events`, `transcript_segments`, `candidates`, `signals`, `clip_revisions`, `exports`. Die tabellen worden hier niet als gerealiseerd gepresenteerd. Bestanden en eerdere exports worden behouden; oude edit-JSON-revisies worden nog niet apart gearchiveerd.

## Selectie en scoring

- Audio: RMS per seconde; afwijking van het brongemiddelde en lokale verandering. Geen classificatie van lachen, schreeuwen of emotie.
- Beeld: gemiddeld absoluut grijswaardeverschil, één frame per seconde. Geen herkenning van games, gezichten of winst/verlies.
- Spraak: Whispersegmenten. Contextvenster van vorige/huidige/volgende segmenten gaat naar MiniLM. Vijf vaste semantische beschrijvingen zijn thema-ankers, geen trefwoordenlijst. Hoogste cosinus wordt omgezet naar een ongekalibreerde feature: `clamp((cosinus - 0.1) × 200, 0, 100)`.
- Met semantische invoer: `0.30 × audio + 0.25 × beeld + 0.45 × semantiek`. Zonder semantiek: `0.55 × audio + 0.45 × beeld`. Deze profielen zijn niet onderling gekalibreerd. Spraakdekking wordt getoond maar krijgt geen scoregewicht.
- Kandidaten ontstaan bij audio ≥25, beeld ≥20 of semantiek ≥35, gevolgd door minimumscore. Geen kandidaat bij afwezigheid van signaal. Tijdgrenzen schuiven waar mogelijk naar Whispersegmentgrenzen.
- Na sortering worden kandidaten verwijderd bij overlap groter dan 35% van het kortste venster; maximaal acht blijven over.

Deze formule is een reproduceerbare redactionele prioriteit, geen kansschatting of bewezen voorspelling. Er is geen bewijs dat een thema daadwerkelijk plaatsvindt. Bij drie identieke ASR-segmenten verschijnt een waarschuwing voor mogelijke hallucinatie. Dit is een beperkte kwaliteitsregel, geen volledige ASR-QC.

## Testbron en reproduceerbaarheid

Echte beelden: NASA SVS, [Apollo 11 restauratievergelijking, item 10451](https://svs.gsfc.nasa.gov/10451), bestand [One Small Step … AppleTv.webmhd.webm](https://svs.gsfc.nasa.gov/vis/a010000/a010400/a010451/One_Small_Step_Comparison_to_Restored_to_Original_wipe_to_Restored_AppleTv.webmhd.webm). NASA vermeldt [gebruiksrichtlijnen voor informatief materiaal](https://www.nasa.gov/nasa-brand-center/images-and-media/). Het bestand is uitsluitend lokaal gebruikt voor een technische/informatieve test, met bronregistratie; er is geen publicatie, endorsement of commerciële rechtenvrijgave. Geen expliciete derdepartij-copyrightmarkering aangetroffen op deze itempagina; dit is geen algemene monetisatievrijgave.

Fixture in `test-output/apollo.webm`: **4.760.119 bytes**, **57,09 s**, **960×540**, audio aanwezig. Het script verwacht deze fixture; er is bewust geen automatische download bij een gewone unit-test.

Uitvoeren met draaiende server:

```powershell
npm.cmd test
node test/e2e.js --asr
```

De fixture kan opnieuw naar die locatie worden gedownload met Node `fetch` of een browser vanuit bovenstaande directe bronlink. De test bewaart nieuwe bronnen, clips en exports; meerdere testruns zijn in de lokale bibliotheek herkenbaar als `NASA-Apollo11-test.webm`.

## Resultaten van de laatste complete ontwikkelaarstest

Run vastgelegd in `test-output/e2e-asr.json`, 12 december 2026, met FFmpeg 6.1.1 en lokaal gecachte modellen. **22,384 s** voor analyse inclusief twee initiële renders; **27,758 s** voor de HTTP-test inclusief import, controle, captioncorrectie en herexport. Dit is één meting, geen representatieve performancebenchmark; eerste modeldownloads en andere belasting veranderen de uitkomst.

| Controle | Waargenomen resultaat |
|---|---|
| Unit-tests | 6 geslaagd: constante bron, RMS, frameverschil, overlap/context, semantisch-only signaal, captionescaping |
| Echte mediaverwerking | Upload/import → transcript → embeddings → selectie → render → download geslaagd |
| Kandidaten | Twee clips, 0–33 s en 33–56,115375 s, scores 53 en 39 |
| Eerste export | 1080×1920, 33,00 s, audio, render/QC/thumbnail 7,045 s |
| Tweede export | 1080×1920, 23,12 s, audio, render/QC/thumbnail 7,125 s |
| Tijdsoverlap | Geen overlap tussen de twee geselecteerde kandidaten; geen inhoudelijke duplicaatmeting |
| Volledige decode van gedownloade eerste MP4 | FFmpeg errorlog leeg |
| Invalid trim | Negatieve start geweigerd met HTTP 400 |
| Externe origin | Geweigerd met HTTP 403 |
| Edit/revisie | Caption gewijzigd, einde naar vijf seconden, centrale crop, revisie 2; vorige download HTTP 409; herexport en actuele download HTTP 200 |
| Exportbeeld | Los frame bekeken: werkelijk NASA-beeld, verticale canvas en leesbare segmentcaption; geen oordeel over volledige video of synchronisatie |
| npm audit tijdens installatie | 0 gemelde kwetsbaarheden op dat moment; geen garantie over binaries/models |

**Kwaliteitsbevinding:** de ruizige archiefaudio levert herhaalde tekst zoals `I think that's a question` in het ASR-resultaat op. Daarom is een herhalingswaarschuwing toegevoegd. Dit resultaat is niet bewezen captionkwaliteit. Semantische scores worden door transcriptfouten beïnvloed. WER, timingfout, A/V-sync, menselijke highlightprecision/recall, NL-kwaliteit en verwachte retentie zijn **niet gemeten**. Er is geen gelabelde testset en geen onafhankelijke Tester-acceptatie. De succesvolle keten bewijst technische werking, geen professionele autonome montagekwaliteit.

## Hardware en kosten

Werkelijk gemeten via Node OS: **AMD Ryzen 5 5600, 12 threads, 31,93 GiB RAM, Windows x64**. WMI/CIM gaf toegang geweigerd; GPU/VRAM zijn onbekend. Daarom CPU q8 en één worker. Geen GPU-aanname of gemeten GPU-belasting in het dashboard.

| Profiel | Aanpak | Status |
|---|---|---|
| Laag | Eén korte opname, CPU tiny q8; desgewenst zonder spraakmodel | Advies, niet op low-endhardware gemeten |
| Middel | Huidige Ryzen/32 GB-configuratie, één worker, 10-minutenlimiet | Bovenstaande 57s-test daadwerkelijk uitgevoerd |
| Hoog | Onderzochte GPU-runtime, sneller/groter ASR en vision, afzonderlijke resourcequeue | Niet geïmplementeerd of gebenchmarkt |

Verplichte maandelijkse SaaS-/API-kosten voor deze kern: **€0**. Stroom, opslag, hardware en licentienaleving blijven kostenposten. Illustratief, niet gemeten: 0,15 kW × 30 draaiuren × €0,30/kWh = €1,35 stroom. Bereken werkelijk verbruik met een energiemeter. Een ChatGPT-/Codex-abonnement is los van lokale inferentie en afzonderlijk gefactureerde API-diensten; deze app gebruikt geen OpenAI-API en heeft geen API-tegoed nodig.

Tijdens oplevering: modellen 170,7 MiB, npm-pakketten 466,3 MiB, FFmpeg-binary circa 79 MiB. Mediaopslag groeit met imports en exportrevisies. De hub-commitrevisies van modellen zijn nog niet gepind; productie vraagt exacte weight-hashes en notices.

## Overdracht en roadmap

1. **Eerste prioriteit:** onafhankelijke review door Tester, eigen toegestane NL/EN-footage, menselijke referentietranscripten en highlightlabels. Meet WER, precision/recall en contextgrenzen; vergelijk groter ASR/VAD met tiny vóór modelkeuze.
2. **Lokale betrouwbaarheid:** opslagquota, cleanup met behoud van goedgekeurde clips, cancellation/pause, resumable jobs, genormaliseerde DB/revisiegeschiedenis, betere captioneditor en browsertests. Updaten en isoleren van decoderproces.
3. **Live-ingest:** afzonderlijke platformadapter voor Streamlink/yt-dlp en officiële discovery-API’s, expliciete rechten, beperkte rolling segmentbuffer, pinnen van kandidaatsegmenten, klokmapping, reconnect en discontinuïteitsregistratie. Credentials/accountkoppelingen blijven buiten deze oplevering.
4. **Inhoudelijke kwaliteit:** gevalideerde lokale semantische/multimodale analyse op kansrijke vensters, chatnormalisatie, gezichtstracking en handmatig corrigeerbare layouts. Geen nieuwe capabilityclaim zonder testbewijs.
5. **Productie:** beveiliging, distributielicenties, hardwareprofielen en langdurige stabiliteitstests. Publicatie-adapters kunnen later als afzonderlijke OAuth-module worden ontworpen; **geen publishing geïmplementeerd of accounts verbonden**.

Open risico's: onbekende GPU, beperkte ASR-kwaliteit op archiefaudio, ongekalibreerde selectie, geen multi-streambuffer, geen duurzame queuehervatting, geen opslagquota en geen professionele editor. Dit document maakt de gerealiseerde ontwikkelaars-slice concreet; de volledige opdracht blijft groter dan deze versie.
