# CLIPVERSE Studio

Ga naar **Start** om een video te kiezen. De resultaten staan in **Mijn clips**. Zie de [handleiding voor de vernieuwde studio](docs/studio-next.md) voor de editor, lokale exports, de kalender en het vergelijken van Shorts.

## Bijwerken op Windows

1. Laat taken afronden en sluit de toepassing, inclusief het bijbehorende servervenster.
2. Dubbelklik op **Bijwerken.cmd** in de programmamap. Ontbreekt het bestand bij een oude installatie? [Sla Bijwerken.cmd op](https://raw.githubusercontent.com/NotSvenover/Clipverse/main/Bijwerken.cmd) naast `start-clipverse.cmd` via **Link opslaan als**. Controleer dat de naam niet eindigt op .txt.
3. Bevestig met **j** en Enter. Start na afloop de toepassing zoals gewoonlijk.

De updater vereist Node.js 24+ en internet. Hij gebruikt de openbare main-versie. Bij een Git-clone moet main schoon zijn en vooruit kunnen zonder samenvoegconflicten. Bij een ZIP-installatie worden afwijkende programmabestanden vervangen na een reservekopie in `%LOCALAPPDATA%\ClipverseUpdates`. Extra bestanden blijven staan. Controleer alleen de versie met `.\Bijwerken.cmd --check`.

CLIPVERSE verwerkt lokale opnamen en ondersteunde YouTube- en Twitch-bronnen tot verticale MP4-clips. Analyse, transcriptie, montage en opslag draaien lokaal. De applicatie luistert op `127.0.0.1`.

## Starten op Windows x64

Gebruik Node.js 24+ en een beschikbare Python 3.10+ via de Windows Python Launcher (`py -3 --version`). Voer de setup bij de eerste installatie uit. Start daarna met `start-clipverse.cmd` of `npm.cmd start`. De Windows-launcher opent de browser zodra zijn eigen studio gereed is. Loopt deze al, dan opent de launcher dezelfde instantie. De studio is bereikbaar op http://127.0.0.1:3212.

```powershell
npm.cmd ci --ignore-scripts
npm.cmd run setup
npm.cmd start
```

Setup downloadt FFmpeg, de yt-dlp- en yt-dlp-ejs-wheels en het YuNet-model in de projectmap. De downloads krijgen een SHA-256-controle. Bij het eerste gebruik van transcriptie zijn Whisper tiny en meertalig MiniLM nodig. De modellen worden gecachet in `data/models`. Video en transcript blijven tijdens inferentie op de computer.

### Herstarten voor updates

1. Sla wijzigingen op in alle open tabbladen. Ga naar **Instellingen → Studio-updates** en kies **Herstarten voor updates**. Bevestig de herstart.
2. De studio wacht op lopende verwerking, monitoring en account- of publicatiewerk. Bij een doorlopende monitor blijft het verzoek wachten. Je kunt later in **Live volgen** de monitor zelf stoppen als de sessie klaar is, of **Herstart annuleren** kiezen zolang de aanvraag wacht. Gepauzeerd werk kun je hervatten via **Wachtrij**. Een geplande lokale inboxlevering binnen twee minuten kan de herstart ook uitstellen.
3. De launcher start uitsluitend zijn eigen serverproces opnieuw. Het tabblad waarin je de herstart aanvroeg, ververst zodra de nieuwe server SQLite en zijn opgeslagen taken heeft geladen. Projecten, bronbestanden, clips, opgeslagen concepten, gekoppelde accounts en geplande taken blijven behouden.

Controleer bij een time-out het oorspronkelijke CLIPVERSE-venster op een startfout. Start `start-clipverse.cmd` opnieuw als de launcher is afgesloten, en kies **Verbinding controleren** in het tabblad. Bij een oudere server zonder deze knop, of een update van de launcher zelf, wacht je eerst tot het werk afgerond is. Sluit daarna het oorspronkelijke CLIPVERSE-venster en start de launcher opnieuw. Als Windows meldt dat poort 3212 bezet is, controleer welk programma die poort gebruikt. De launcher sluit geen ander programma af.

## Van bron naar clip

1. Plak een ondersteunde videolink, replay, stream- of kanaallink op **Home** of **Clips maken**.
2. Klik op **Automatisch clips maken**. CLIPVERSE analyseert opnamen lokaal, herkent de gesproken taal met meertalig Whisper, kiest clipgrenzen en rendert verticale MP4-bestanden. Voor een livebron start dezelfde knop lokale monitoring tot je die stopt. Onder **Meer opties** kun je de taal, duur of montage instellen of **Alleen importeren en zelf bewerken** kiezen. Vanuit **Live volgen** kun je een begrensde monitoringsduur instellen. Bij onvoldoende aanwijzingen kan een analyse zonder clips eindigen.
3. Volg de verwerking in Home. De downloadfase toont het percentage van het actuele downloadonderdeel. Analyse toont de dekking van de bron zodra een analysevenster klaar is. Tijdens het renderen volgt een schatting zodra er een gemeten rendertijd is.
4. Bekijk de score en het bewijsfragment in **Clipbibliotheek**. Speel de MP4 af, bewerk de clip of download één clip of een ZIP met alle of geselecteerde clips. De app bewaart bronlink, maker en revisies in SQLite en plaatst nieuwe resultaten bovenaan.
5. Na een herstart hervatten lopende analyses vanaf hun laatste checkpoint. Ingeschakelde kanalen op de volglijst beginnen opnieuw met detectie. Een losse monitorsessie start je zelf opnieuw. Met **Stop monitoring** schakel je ook hervatten van een volglijstkanaal uit.

Bij voorkeur staan alleen bronlinks in CLIPVERSE die je via de aanbieder mag ophalen en waarvan je het beeld mag bewerken. De bronvoorkeur en afspraken verschillen per platform. De app gebruikt geen accounts, cookies of DRM-opties. [YouTube-voorwaarden](https://www.youtube.com/t/terms) · [Twitch-voorwaarden](https://www.twitch.tv/p/en/legal/terms-of-service/)

## Ingest en montage

- **Opnamen.** Lokale uploads worden gestreamd naar schijf. yt-dlp downloadt beschikbaar gestelde YouTube- en Twitch-opnamen met herhaalde pogingen bij netwerkfouten. Lokale en URL-bronnen hebben geen vaste limiet in uren of bestandsgrootte. De opslaggrenzen gelden wel. Een download kan na een opslagpauze gedeeltelijke bestanden hergebruiken als de bron en downloader dat toelaten. Een al geïmporteerde opname kan opnieuw worden gebruikt.
- **Monitoring.** Voeg een kanaal met onbeperkte duur toe om het op de volglijst te zetten. De app controleert offline kanalen ongeveer elke 12 seconden. Bij een toegankelijke uitzending start FFmpeg een hernieuwbare HLS-capturesessie van maximaal zes uur per verbinding. Na het einde of wegvallen van HLS vraagt de app opnieuw een streamadres op. Een kanaal gaat weer naar de wachtstand als het offline is. Het verlopen van de gekozen monitoringduur en handmatig stoppen beëindigen de sessie. De limiet voor actieve monitors is instelbaar. Extra ingeschakelde kanalen wachten op een vrij slot.
- **Doorlopend verwerken.** Live neemt FFmpeg segmenten van ongeveer 30 seconden op. Overlappende vensters worden op volgorde verwerkt. Het actieve scherm toont verstreken tijd, uptime sinds de starttijd van het platform of sinds detectie, verbinding, gebufferde seconden, taakfase, highlights en beschikbare clips. De app bewaart bronvensters van geselecteerde clips voor nabewerking en ruimt verwerkte tijdelijke vensters zonder clips op. Als de analyse structureel achterloopt, kan de tijdelijke buffer de oudste nog niet verwerkte segmenten overslaan. De monitor toont hoeveel seconden zijn overgeslagen. Verlaag bij aanhoudende achterstand het aantal gelijktijdige kanalen.
- **Lange analyse.** Vensters van 240 seconden met 90 seconden overlap delen één lokale inferentie- en renderwachtrij. De app bewaart voortgang en transcriptdelen per venster en kan clips tonen terwijl latere vensters nog worden onderzocht. Duplicaten worden aan de hand van overlap, citaat of signatuur gefilterd. Bij een begrensd aantal clips wordt het gekozen aantal gaandeweg gevuld met kandidaten die aan de scoregrens voldoen. Opnamen die korter zijn dan één venster worden binnen dat venster op score gerangschikt.
- **Opslag en rekenkracht.** Open **Instellingen** voor schijfreserve, een optioneel totaalquotum voor het gegevensgebied, CPU-threads per FFmpeg- of inferentietaak, GPU-toestemming voor MiniLM, het aantal actieve monitors en de tijdelijke buffer per kanaal (standaard 10 minuten, instelbaar van 3 tot 60). Het CPU-aantal geldt per beheerde taak. GPU-toestemming schakelt alleen DirectML voor MiniLM in. Bereikt de app de opslaggrens, dan pauzeren monitoring en doorlopende taken waar mogelijk. Een lokale upload kan bij opslagtekort opnieuw worden gestart. Geïmporteerde opnamen, bestaande clips, prullenbak en editorrevisies worden niet automatisch verwijderd om ruimte te maken.

- **Score.** De selectie combineert audio-energie ten opzichte van lokale basislijnen, beweging, transcript, reacties en beschikbare publieksmetingen. Langdurig hard geluid levert op zichzelf geen hypepiek. Bevestigde reclame-intervallen worden uitgesloten. Een lokale integratie kan gefilterde aantallen per seconde aanbieden via `POST /api/monitors/:id/chat` met `captureId`, `start` in opnameseconden en `chat` en/of `emotes`. Lever minimaal 15 seconden voorgeschiedenis voorafgaand aan een onderzochte piek mee. De monitor kan zonder deze gegevens blijven werken. De score is een redactionele schatting. De app gebruikt transcriptgrenzen om context te bewaren, maar Whisper kan woorden missen, tekst herhalen of midden in een zin segmenteren. Tijdsgebaseerde overlapcontrole geldt per analyse en over meerdere verbindingen met dezelfde uitzending.
- **Montage.** Automatisch herkadreren is de standaard op de startpagina. Spreker volgen gebruikt bij twee gezichten aanhoudende mondbeweging tijdens getimede spraak om te schakelen. De analyse is een schatting. Controleer de uitsnede en de transcriptie vóór gebruik. Viral Streamer blijft beschikbaar. YuNet en beeldbeweging helpen een stabiele verticale uitsnede te kiezen. Bij verspreide gezichten, onzekere detectie of beweging buiten de crop past het volledige bronbeeld op een vervaagde achtergrond van dezelfde opname. De Gaming-preset gebruikt dezelfde adaptieve kadrering. Eerdere split-screenclips kunnen hun opgeslagen layout opnieuw gebruiken.

### Viral Streamer bewerken

Kies in de clipeditor de layout **Viral Streamer**. Pas het knipbegin, knipeinde, captiontekst en tijdcodes in bronseconden aan. **TikTok** en **YouTube Shorts** verschuiven de veilige tekstzone. Een ingevulde openingshook verschijnt maximaal 2,6 seconden. Bij betrouwbare woordtijdcodes kan de preset een korte openingsvraag uit het transcript overnemen.

Automatische montage gebruikt witte ondertitels met zachte schaduw, een geel actief woord en een korte animatie. Kleuren en **Minder beweging in ondertitels** zijn instelbaar. De indeling volgt zinsdelen, woordtijden en pauzes. Bij Whisper-uitvoer per segment benadert CLIPVERSE woordtijden aan de hand van hoorbare activiteit en meldt die schatting. De gerenderde preview gebruikt dezelfde tekstlaag als de MP4-export.

De export wordt lokaal gedecodeerd en gecontroleerd op duur, resolutie, audiostream, tijdstempels, zwarte of stilstaande beelden, stilte en transcriptgrenzen. **Render controleren** betekent dat de export klaarstaat voor redactionele controle. Sprekerprioriteit is een voorzichtige heuristiek op basis van mondbeweging en woordtijdcodes. Ze werkt alleen binnen een uitsnede waarin de gedetecteerde reacties ook passen.

- **Open werk.** Kick, platformchat, sprekeridentificatie, het automatisch lokaliseren van facecams, semantisch herkennen van game-uitkomsten, automatische stilteverwijdering, zoomeffecten en hardware-encoding zijn nog open. Twitch- en YouTube-ingest is afhankelijk van de ondersteunde extractors en bronbeschikbaarheid. Scores zijn niet gekalibreerd op werkelijk bereik.

De keuze voor yt-dlp combineert VOD, replay en metadata in één projectlokale CLI. FFmpeg verzorgt segmentatie en montage. Streamlink is onderzocht als live-alternatief. Twitch Helix en YouTube Live Streaming API hebben credentials nodig voor relevante workflows en zijn geen media-acquisitielaag. YuNet is een lokaal gezichtsdetectiemodel onder MIT. [yt-dlp](https://github.com/yt-dlp/yt-dlp) · [FFmpeg-segmentatie](https://ffmpeg.org/ffmpeg-formats.html#segment_002c-stream_005fsegment_002c-ssegment) · [Streamlink](https://streamlink.github.io/cli.html) · [Twitch Helix](https://dev.twitch.tv/docs/api/reference/#get-streams) · [YouTube Live Streaming API](https://developers.google.com/youtube/v3/live/docs) · [YuNet](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet)

## Testen

```powershell
npm.cmd test
node --test --test-isolation=none test/monitoring-e2e.js
node test/e2e.js --long
node test/editor-e2e.js
```

De monitoringtest gebruikt een geïsoleerde database, een gecontroleerde HLS-server en gegenereerde MP4's van 02:00:05 en 24:00:30. De URL-import gebruikt yt-dlp en een lokale HTTP-server. De test gebruikt gesimuleerde platformmetadata voor live, offline en replay. Een mislukte HLS-verbinding en aansluitend herstel gebruiken echte HTTP- en FFmpeg-processen. Daarnaast controleert de test dubbele starts, meerdere actieve monitors, een tijdelijk uitgeput opslagquotum, checkpoint-hervatting en het herstelpad voor ingeschakelde kanalen. Bij handmatig stoppen controleert de test of een open HLS-verbinding sluit en het uitgeschakelde kanaal bij herstel uitgeschakeld blijft. De duur van monitorsessies wordt getest met een gesimuleerde klok. De 24-uursfixture bevat 24 uur aan videotijdcodes.

De clip-E2E schrijft database, exports en JSON-rapport onder `test-output/viral-qa-*/`. Met `--long` wordt de NASA-fixture verlengd tot 300 seconden om te testen of een echte gevalideerde export verschijnt voordat analyse klaar is. [NASA-videobron](https://svs.gsfc.nasa.gov/10451/)

Een doorlopende productierun van 24 uur en actuele downloads of livestreams van YouTube/Twitch maken geen deel uit van deze tests. Bronbeschikbaarheid, extractorwijzigingen, schijfprestaties en verwerkingstempo bepalen de praktische capaciteit. Tijdens een verbroken verbinding of opslagpauze kan livebeeld verloren gaan. Ook bij hernieuwen kan de HLS-server een deel opnieuw aanbieden of overslaan. Een volglijst bewaart de kanaalinstellingen, geen offline gemaakte media.

De bestaande onderzoeks-, ontwerp- en opleverdocumenten beschrijven de eerdere lokale MVP. De gebruikersdatabase blijft `data/clipverse.sqlite`. Bronnen, exports, modellen en tools staan in `data/`.

## Highlightselectie voor nieuwe analyses

De productiecode gebruikt lib/highlights.js. De eerdere selectCandidates-functie in lib/media.js blijft beschikbaar voor bestaande tests en vergelijking. Het bronbestand wordt in vensters van 240 seconden met 90 seconden overlap gelezen. Binnen een opname hebben de middelste vensters aan beide kanten 45 seconden marge. Per gebeurtenis worden maximaal 90 seconden aan grijsbeelden (1 Hz), geluidsniveaus en beschikbare tekst onderzocht. Het meertalige model vergelijkt naburige uitspraken met thema’s. YuNet meet lokaal gezichtskenmerken. De app kan minder dan het gevraagde aantal clips leveren, ook nul. De ondergrens is 35 of de hogere ingestelde grens.

Open **Clipbibliotheek → Waarom geselecteerd?**. De details en tijdcodes beschrijven de oorspronkelijke selectie binnen het bronbestand, ook na een handmatige trim. De zeven basisgewichten zijn opening 20%, entertainment 20%, emotionele impact 15%, verhaal 15%, zelfstandigheid 10%, beeldhelderheid 10% en deelbaarheid 10%. De totaalscore deelt door de som van de beschikbare gewichten. Een streepje geeft een ontbrekend signaal aan. De inschatting gebruikt onder meer de positie van de eerste uitspraak, beeldverandering, beeldcontrast, aanwijzingen voor emotie in tekst, vraag en vervolg, zinsafsluiting en eventuele publiekspieken. Dit zijn benaderingen. Zekerheid is een kwalitatieve indicatie van de aanwezige context.

Optioneel accepteert POST /api/sources/:id/analyze naast de bestaande velden een object signals met speakers (lijst van objecten met start, end in bronseconden en id als tekst), chat en emotes (reeksen van voor spam en vertraging gecorrigeerde aantallen per bronseconde, vanaf seconde nul). Stuur uitsluitend toegestane tellingen en anonieme labels. De gegevens blijven bij de lokale bron voor heranalyse. Stuur een leeg signals-object om ze te wissen. Een piek vereist minstens drie waarnemingen en twee standaardafwijkingen boven de voorgaande 15–60 seconden met een minimale spreiding van één. Er is geen platformchat gekoppeld.

Categorieën en citaten blijven afhankelijk van transcriptkwaliteit. Mondbeweging en ritmische geluidspulsen zijn aanwijzingen voor activiteit. Het systeem kan daarmee geen lach of emotie vaststellen. Controleer bij lage zekerheid de opening, het citaat en de volledige reactie. Zonder bruikbare tekst bevatten titels alleen waarneembare gebeurtenissen of tijdcodes.

### Lokale vergelijking op Apollo 11

De 57,09 seconden lange NASA-testopname is met dezelfde doelduur van 15 seconden en ingestelde grens van 20 verwerkt. De oude selectie gaf 0–15, 14,75–29,75 en 32,84–47,75 seconden. De eerste twee overlappen 0,25 seconde. De eerste opening blijft lang in hetzelfde vergelijkingsbeeld. In het derde fragment herhaalt Whisper dezelfde regel drie keer. De nieuwe selectie met en zonder transcript gaf één clip van 18–29 seconden. Het vergelijkingsbeeld gaat rond seconde 20 over in een enkel beeld. De clip eindigt bij lage geluidssterkte. Het verhaaleinde is niet bevestigd. Score 78 gebruikt slechts 50% van het basisgewicht. De oude en nieuwe scores hebben verschillende definities.

- [Oude meting](test-output/viral-qa-661e8f05-7cc6-4ab0-8429-8589be2b1578/e2e-asr.json)
- [Nieuwe meting](test-output/viral-qa-3216d42f-bfd9-4dd5-a3ae-d1427aae5ece/e2e-asr.json)
- [Controle zonder Whisper](test-output/viral-qa-521ebef7-ef61-4452-9cc2-6c32f7269f95/e2e.json)
- [Beeldvergelijking van drie oude fragmenten en de eerste nieuwe render](test-output/highlight-comparison.jpg)

De controles met echte video betreffen één korte opname. De tests voor Nederlandse gesprekscontext, publiekspieken en sprekerlabels gebruiken testgegevens. Deze vergelijking meet geen kwaliteit op lange streameropnamen, echte streamerreacties of bereik.

### Editor

Open een clip vanuit **Editor**, **Clipbibliotheek** of **Projecten**. De tijdlijn gebruikt bronseconden. Versleep de afspeelkop of de segmentgrepen en gebruik de velden **Begin** en **Einde** voor precieze tijdcodes. Met de bronpositie en vensterzoom bereik je ook beeld buiten de aanvankelijk gegenereerde clip. De montage kan maximaal 24 segmenten en 120 seconden bevatten, binnen de opgenomen bron.

Druk op **S** om bij de afspeelkop te splitsen, **Delete** om het gekozen segment te verwijderen en **Ctrl+Z** of **Ctrl+Shift+Z** voor ongedaan maken en opnieuw uitvoeren. Gebruik **Spatie** voor afspelen en pauzeren en de pijltjestoetsen om een frame te stappen. De preview gebruikt de gemeten bronframerate als die beschikbaar is. Tijdcodes van bewerkte zinnen blijven in bronseconden. Wanneer je tekst of timing wijzigt, vervalt de oude woordmarkering voor die zin.

De directe preview toont de montage, handmatige uitsnede en ondertitels tijdens het bewerken. **Rendercontrole** genereert dezelfde 1080×1920-versie als **Exporteer MP4**, inclusief automatische kadrering, libass-tekstanimatie en audiofilters. Je kunt tussen beide previewmodi en het originele beeld wisselen. Rendercontrole laat de eerdere downloadbare export intact.

Concepten worden tijdens het bewerken in SQLite opgeslagen. Bij een revisieconflict blijft het lokale concept beschikbaar en kun je kiezen welke versie je wilt gebruiken. Via de editor, bibliotheek en projectclips kun je clips selecteren, downloaden, dupliceren, hernoemen en naar de prullenbak verplaatsen. Gebruik **Herstellen** in de bibliotheek om ze terug te zetten. Definitieve verwijdering vraagt een afzonderlijke bevestiging en verwijdert uitsluitend clipbestanden.

Test de editor met een nieuw gemaakte synthetische bron en geïsoleerde SQLite-database via `node test/editor-e2e.js`. De test vergelijkt controlepreview en export na decodering en controleert concepten, herstart, ZIP en de prullenbak. De optionele vlag `--browser` gebruikt Edge headless met een wegwerpprofiel. `--dom=<pad-naar-linkedom>` toetst UI-interacties in een DOM-omgeving zonder videoweergave.

### Cinematic Beat Edit

Start CLIPVERSE met `npm.cmd start` en open http://127.0.0.1:3212. Laad via Home een URL of lokaal videobestand en kies **Cinematic Beat Edit openen** bij de bronpreview. Je kunt ook via de navigatie een eerder opgeslagen bron kiezen.

1. Kies een bronvenster en laad je lokale muziek. De golfvorm toont gemeten aanslagen als kleine markeringen. Beluister de track, plaats de dropmarker en gebruik desgewenst **Drop naar dichtstbijzijnde beat**. Het eerste beatshot begint op die positie in de track.
2. Kies **Montage voorstellen** voor een doorlopende dialoog, een rustiger reactiemoment en kortere shots op basis van gemeten beeldwissels. Met bruikbare transcriptgrenzen kan het einde van de dialoogfase verschuiven. Geef handmatig bronbereiken op of wijzig, verplaats, vervang of herhaal de voorgestelde shots. Controleer of close-ups en ruimere beelden hetzelfde onderwerp volgen. Met **Schone dialoogknip** maak je een enkel shot met bronaudio.
3. Bewerk de ondertitels in bronseconden, met één tot drie woorden per regel. Tijdcodes uit een bestaand bruikbaar transcript worden hergebruikt. Lokale Whisper is optioneel en kan bij eerste gebruik modelbestanden ophalen. Segmenten van meer dan drie woorden zonder woordtijdcodes vragen handmatige invoer.
4. Kies originele verhouding of verticale 1080×1920, pas kleurcorrectie en intensiteit aan en render. De verticale versie bewaart het hele scherpe bronbeeld op een vervaagde achtergrond. Het lichtaccent is optioneel. Vergelijk met **Origineel** en download bij **Bewerkt** precies het bestand dat als controlepreview afspeelt. Je kunt een gerenderde montage later met dezelfde instellingen heropenen.

De montage ondersteunt maximaal 18 shots en 90 seconden uitvoer. Automatische voorstellen analyseren maximaal 120 bronseconden. Muziek mag 1–180 seconden duren. Beatsnapping verplaatst een shotgrens hoogstens 0,34 seconde naar een gemeten aanslag. Bij een onduidelijk ritme meldt de studio dit en blijft de handmatig gekozen timing gelden. De drop kies je op gehoor of via de golfvorm. Ducking reageert op het volumeniveau van bronaudio en kan daardoor ook reageren op hard achtergrondgeluid. De optionele schatting van shotgrootte meet gezichtsgrootte met het aanwezige lokale model. Controle op identiteit en samenhang blijft redactioneel.

`node test/cinematic-e2e.js` test lokale muziek en video in een geïsoleerde database, inclusief gedecodeerde MP4's in beide formaten. Voeg `--dom=<pad-naar-linkedom>` toe voor de bedieningstest. Zet eventueel `CLIPVERSE_CPU_ONLY=1` om dezelfde test met software-encoding uit te voeren. Testbestanden staan in `test-output/cinematic-*/`.

### Ontdekken

Open **Ontdekken** voor YouTube en TikTok. Filter op onderwerp, maker, taal, publicatiedatum en duur. Open een kaart voor de originele post, beschikbare metadata en de officiële ingesloten speler. Met **Opslaan** bewaar je een bronlink in SQLite. Vernieuw een opgeslagen TikTok-link om opnieuw te meten. Plak één of meer postlinks om ze te controleren of geef toestemming voor batchimport. Een lokale upload opent dezelfde bronpreview met Auto Clips, Spreker volgen en Cinematic Beat Edit.

- **YouTube** gebruikt een reeds beschikbare Data API-sleutel uit de procesomgeving `CLIPVERSE_YOUTUBE_API_KEY`. Zonder zoektermen vraagt het de Nederlandse `mostPopular`-lijst op. Met onderwerp of maker gebruikt het `search.list`. De actuele populariteitslijst omvat muziek, film en gaming. De feed toont video's tot 180 seconden als kandidaten met onbekende Shorts-status. Plak een specifieke `/shorts/`-link voor een bekende Shorts-URL. De studio toont officiële weergaven en bewaart de bronlink. Afgeleide cijfers uit YouTube API-data zijn uitgeschakeld. [Videos.list](https://developers.google.com/youtube/data/reference/rest/v3/videos/list) · [Search.list](https://developers.google.com/youtube/data/reference/rest/v3/search/list) · [API-beleid](https://developers.google.com/youtube/terms/developer-policies/)
- **TikTok** gebruikt bestaande advertentietoegang voor de zakelijke Discovery API via `CLIPVERSE_TIKTOK_ACCESS_TOKEN`, `CLIPVERSE_TIKTOK_ADVERTISER_ID` en `CLIPVERSE_TIKTOK_HASHTAG_IDS`. Vul bij de laatste instelling maximaal tien bestaande hashtag-ID's uit `trending_list` in, gescheiden door komma's. Het land van de feed wordt bepaald door `CLIPVERSE_TIKTOK_COUNTRY` en is standaard NL. De feed vraagt de laatste zeven dagen op en toont maximaal twintig unieke posts in providervolgorde. Zonder toegang kun je het openbare Creative Center openen en postlinks plakken. De speler en oEmbed blijven afhankelijk van de beschikbaarheid van de post. [Zakelijke Discovery API](https://business-api.tiktok.com/gateway/docs/index?doc_id=1825119056527362&language=ENGLISH) · [Creative Center](https://ads.tiktok.com/creative/creativeCenter/trends/video) · [TikTok-speler](https://developers.tiktok.com/docs/en/embed-player)
- Een **TikTok-gemiddelde per uur** deelt het openbare aantal weergaven door de leeftijd van de post. **Gemeten groei** toont het verschil tussen twee waarnemingen met tijdstempels die minstens één uur uit elkaar liggen. Beide cijfers kunnen ontbreken. Ontbrekende metadata telt niet mee voor specifieke datum- en duurfilters. Gebruik de bronlink of upload een bevoegd bronbestand bij beperkte media. TikTok-import gebruikt de downloadvariant van het platform om de aanwezige markering te behouden.

### Watermerk

Kies **Watermerk** in de navigatie of open het bij een bron of in de editor. Kies bronmateriaal waarvoor je bevoegdheid hebt. Bewerk of verwijder een eigen PNG-laag, gebruik een schone bron als vervanging, of selecteer een gebied om te vervagen of lokaal via de omliggende pixels te herstellen. Voor bijsnijden selecteer je het beeld dat je wilt behouden. De uitvoer behoudt het broncanvas en schaalt het gekozen gebied daar passend in.

Stel het begin en einde in bronseconden in. Zet de afspeelkop stil, versleep de selectie of wijzig X en Y, en voeg zo nodig extra keyframes toe. De positie interpoleert tussen keyframes bij vaste breedte en hoogte. **Ongedaan maken** herstelt de laatste wijziging zolang deze bron in het paneel geopend blijft. Bij vervanging wissel je tussen de oorspronkelijke en schone bron. Ingebakken pixels kunnen niet perfect worden hersteld.

**Render controlepreview** maakt met FFmpeg een afzonderlijke MP4. **Exporteer aparte MP4-kopie** downloadt hetzelfde bestand. **Open kopie in montage** voegt het toe als bron voor de bestaande presets. Heropen zo'n kopie in Watermerk om de bewerkbare instellingen en het eigen logo terug te laden. De oorspronkelijke bron en bronvermelding blijven in het project beschikbaar.

De reproduceerbare tests staan in `test/discovery-provider-contract.js` en `test/discovery-watermark-e2e.js`. De providertest gebruikt lokale antwoorden volgens de officiële schema's. De mediatest gebruikt een aparte database, CPU-encoding en gedecodeerde frames met audio. De bedieningstest draait via `node test/discovery-watermark-dom.js <pad-naar-linkedom>`.

## Reclame en onderbrekingen

Onder **Instellingen** staat **Reclame en onderbrekingen automatisch overslaan** standaard aan. De wachtrij toont per taak de tijden, redenen en aantallen. Bij twijfel blijft de clip beschikbaar met een controleverzoek. Via **Prullenbak** en **Herstellen** kun je een getroffen clip terugzetten. Een onderbroken export moet je na herstel opnieuw renderen. Een voltooide export blijft bij de clip. Herstelde clips zijn beschermd tegen volgende meldingen.

De analyse gebruikt grijswaardenbeelden van 64 bij 36 pixels per seconde, beeldverschillen, audioniveaus en waar beschikbaar Nederlands of Engels transcript. Bij URL-import worden expliciete reclamehoofdstukken met begin- en eindtijd ingelezen. Er is geen OCR of rechtstreekse koppeling met advertentieplatforms. Een stil scherm met muziek of een gesproken aftelling tijdens een spel kan daarom alleen een controleverzoek krijgen. De detector verandert de weergave en opname van platformadvertenties niet.

Adapters kunnen bij analyse signals.breaks aanleveren of tijdens de taak POST /api/jobs/:id/breaks gebruiken. Tijden zijn in seconden vanaf het begin van de bron of het actuele opnamevenster. Het einde valt buiten het interval. Geef alleen bevestigde onderbrekingen als markers door. Transcriptdelen mogen ook afzonderlijk worden aangeleverd.

```json
{"markers":[{"start":10,"end":25}],"segments":[{"start":45,"end":48,"text":"Gebruik mijn code voor tien procent korting"}]}
```

Tijdens selectie en renderen worden resterende kandidaten gebruikt om vrijgekomen plekken op te vullen. Na afronding kan een melding nog onbewerkte automatische clips naar de prullenbak verplaatsen. Dan start er geen nieuwe analyse. Uitschakelen stopt nieuwe detecties en laat eerdere beslissingen intact. Een opnamevenster met bevestigde onderbrekingen blijft bewaard, ook als daaruit geen clip komt. Houd bij langdurige monitoring het schijfgebruik in de gaten.

Lokale controles zijn beschikbaar via node test/interruptions.test.js, node test/breaks-e2e.js (met test-output/apollo.webm), node test/breaks-layout.js en node test/monitoring-e2e.js.

## Viral clips vernieuwen

**Vernieuwen** vraagt de bronnen opnieuw op. Gelijktijdige verzoeken delen dezelfde controle. Zolang de pagina zichtbaar is, controleert de studio automatisch elke 15 minuten. Onder **Bronstatus** staan de bevestigde en getoonde clips per platform en de uitkomsten per profiel, zoekterm en gecontroleerde post. **Nieuw** betekent dat de kaart voor het eerst na de eerste succesvolle controle in de feed verschijnt. De kaart toont daarnaast de oorspronkelijke publicatietijd.

Als een deel van een bron uitvalt, blijven eerdere resultaten van die bron tot maximaal zeven dagen na publicatie beschikbaar met het label **Eerder gecontroleerd**. De laatste succesvolle meting blijft zichtbaar. De studio bewaart de recente cache en eerder getoonde platform-ID's lokaal in de bestaande SQLite-database.

YouTube gebruikt openbare Shorts-profielen en zoekresultaten. TikTok gebruikt openbare profielvoorbeelden en controleert de posts afzonderlijk. De openbare TikTok-zoekpagina bleek geen betrouwbaar clipoverzicht te leveren. Kick gebruikt zijn bestaande publieke clipbron. Beschikbaarheid kan per regio en verzoeklimiet verschillen.

### Twitch Helix instellen

1. Registreer desgewenst zelf een Twitch-app. Vraag met de Twitch Client Credentials-flow een app-toegangstoken aan. Voor publieke kanalen en clips zijn geen gebruikersscopes nodig. Bewaar het clientgeheim in je eigen beveiligde beheeromgeving. [Appregistratie](https://dev.twitch.tv/docs/authentication/register-app/) · [App-toegangstoken](https://dev.twitch.tv/docs/authentication/getting-tokens-oauth/#client-credentials-grant-flow) · [Get Clips](https://dev.twitch.tv/docs/api/reference/#get-clips)
2. Open PowerShell in de projectmap. Voer de waarden alleen in die lokale sessie in. De studio leest de volgende procesvariabelen wanneer je haar start.

```powershell
$env:CLIPVERSE_TWITCH_CLIENT_ID = Read-Host 'Twitch Client-ID'
$clipverseTwitchToken = Read-Host 'Twitch toegangstoken' -AsSecureString
$env:CLIPVERSE_TWITCH_ACCESS_TOKEN = [System.Net.NetworkCredential]::new('', $clipverseTwitchToken).Password
try {
    node server.js
} finally {
    Remove-Item Env:CLIPVERSE_TWITCH_ACCESS_TOKEN, Env:CLIPVERSE_TWITCH_CLIENT_ID
    $clipverseTwitchToken.Dispose()
}
```

3. Open **Viral clips**, klap **Bronstatus** en **Twitch instellen** open en kies **Verbinding testen**. De test verifieert het token en de Client-ID en leest via Helix een openbaar kanaal en de clips. Stel bij een verlopen of ingetrokken token lokaal een nieuw app-token in voor de volgende start. [Tokenvalidatie](https://dev.twitch.tv/docs/authentication/validate-tokens/)
## Onderzoeksverbeteringen en validatie

De automatische selectie gebruikt dezelfde analyse voor opnamen en livevensters. Ze weegt een vraag vlak voor de reactie mee, kan een compleet snel antwoord als einde kiezen en kort een stille uitloop in wanneer ook het beeld rustig blijft. Bevestigde sponsor- en verkoopblokken vallen af. Bij livevensters kan de publieke chatreactie tot vier seconden na het moment meetellen. De bestaande overlap- en citaatfiltering blijft onderdeel van de selectie.

De gelabelde NL/EN-regressieset bevat acht synthetische tijdlijnen van 85 seconden en drie gewenste momenten. Een uitvoer telt als bruikbaar als hij het gelabelde interval met maximaal 0,25 seconde tolerantie afdekt. De grensfout middelt de absolute afwijking van begin en einde bij de gevonden momenten.

| Meting | Nulmeting | Huidig |
|---|---:|---:|
| Bruikbare clips per tien kandidaten | 6 | 10 |
| Gewenste momenten gevonden | 3/3 | 3/3 |
| Foutieve selecties | 2 | 0 |
| Foutieve selecties per synthetisch uur | 10,59 | 0 |
| Gemiddelde grensfout | 0,742 s | 0,525 s |
| Selectietijd per set, afzonderlijke run | 6,18 ms | 6,04 ms |

De tijden zijn het gemiddelde van 30 herhalingen en schommelen per run. De tijdmeting omvat kandidaatselectie en ontdubbeling. De fixtures bevatten vooraf ingevulde transcriptie- en mediametingen. Echte videokwaliteit, WER, end-to-end captionvertraging en herkenning van de juiste facecam vergen gelabelde opnamen. De bestaande Whisper-, caption- en kadreringsinstellingen zijn behouden op basis van de huidige regressiedekking.

Voer de vergelijking vanuit de projectmap uit met PowerShell en Node 24.

```powershell
git show cbd4bf588968c7fb917d6c4c338fe09f707680db:lib/highlights.js | Set-Content -Encoding utf8 test-output/research-baseline.js
$env:CLIPVERSE_HIGHLIGHT_BASELINE='test-output/research-baseline.js'
node --test --test-isolation=none test/highlight-regression.test.js
Remove-Item Env:CLIPVERSE_HIGHLIGHT_BASELINE
```

In de onafhankelijke testrun kostte selectie en ontdubbeling 5,82 ms per set voor de nulmeting en 5,60 ms per set voor de huidige code. De grensfout daalde van 0,742 s naar 0,525 s. Het aantal foutieve selecties daalde van twee naar nul, ofwel van 10,59 naar 0 per gesimuleerd uur. Deze extrapolatie gebruikt acht synthetische tijdlijnen van elk 85 seconden.

De publicatiemock controleert ook een YouTube-antwoord met openbare zichtbaarheid, een verwerkt uploadrecord en een expliciet mislukte verwerking. Zowel bij directe als bij geplande uploads meldt CLIPVERSE dan de verwerkingsfout en toont het geen bevestigde openbare publicatie.

- **Geïmplementeerd:** Viral clips en Mijn clips tonen linkstatus, bron, toestemming en lokale beschikbaarheid. Een opgeslagen link kan lokaal worden bewaard zonder providerverzoek. Koppel bevoegd materiaal via de bestandskiezer. Kies bij herstel het oorspronkelijke bestand met dezelfde SHA-256. De studio herstelt het bronpad onder hetzelfde ID, zodat montages en exports gekoppeld blijven. Oude bronnen zonder hash kunnen als aparte bron worden geïmporteerd.
- **Lokaal gevalideerd:** FFmpeg-rendering en decodering, SQLite-herstart, bronherstel, HLS-vensters, reconnect en opslagpauze. De 24-uursklok is gesimuleerd. Publicatiefeedback onderscheidt het lokale concept, een voltooide upload, levering aan TikTok-inbox en bevestigde openbare publicatie. Overdracht, planning en platformbewijs zijn met mocks getest. MP4-export blijft beschikbaar.
- **Optioneel en mock-getest:** OBS WebSocket 5 op `127.0.0.1:4455` gebruikt het ingestelde OBS-wachtwoord in de browser. Een opgeslagen replay geeft een melding en opent op verzoek de lokale bestandskiezer. Zie het [OBS WebSocket-protocol](https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md#replaybuffersaved).
- **Optioneel en mock-getest:** een vertrouwde lokale collector kan Twitch EventSub `channel.chat.message` of Kick `chat.message.sent` doorgeven aan `POST /api/monitors/:id/chat` als JSON met `captureId`, `start`, `length` (16–120 seconden) en `events` met `second`, `type` en `event`. Gebruik hele opnameseconden vanaf nul in de huidige `captureId`. Laat de collector platformtoegang, eventverificatie en tijdsuitlijning afhandelen. CLIPVERSE telt unieke afzenders per seconde en verwerkt emotes en pieken binnen het huidige opnamevenster. Zie [Twitch EventSub](https://dev.twitch.tv/docs/eventsub/eventsub-reference/#channelchatmessage) en [Kick-webhookpayloads](https://github.com/KickEngineering/KickDevDocs/blob/main/events/event-types.md#chat-message).
- **Open:** echte OBS- en platformvalidatie, een collector die platformabonnementen beheert, langdurige productieruns en kwaliteitsmetingen op echte NL/EN-opnamen. De bestaande openbare feedbronnen en expliciete importfuncties zijn nog aanwezig. Het lokale linkpad vermijdt automatische media-import. De geïsoleerde DOM-test slaagt. Edge startte in deze sessie niet door een sandboxblokkade, waardoor de volledige browsertest openstaat.
