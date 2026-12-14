# CLIPVERSE — ontwerp en UX-onderzoek

Designerbijdrage · 12 december 2026 · Nederlands · status: ontwerpspecificatie, geen implementatie.

## 1. Afbakening en besluit

De eerste gebruikerservaring draait om één volledige route: bron toevoegen → analyse volgen → kandidaten beoordelen → tijden en ondertitels aanpassen → verticale MP4 exporteren en downloaden. Een rustige, donkere montageomgeving geeft video en transcript de meeste ruimte. Alle tellers, scores en activiteit komen uit aantoonbare verwerking. Onbekend is een eigen toestand, nooit automatisch nul.

Dit document bevat uitsluitend onderzoek en ontwerp. Backendarchitectuur, detectiemodellen, hardwareonderzoek, juridische beoordeling en implementatie blijven bij de andere teamrollen. De projectmap bevatte bij inspectie geen bestanden. Er zijn geen bestaande bijdragen aangepast en geen pakketten geïnstalleerd.

## 2. Publieke bronnen en ontwerpconclusies

Onderstaande links zijn op 12 december 2026 met web search gevonden of rechtstreeks geopend en inhoudelijk gelezen. Leveranciersinformatie beschrijft aangeboden functies; deze controle bewijst geen detectiekwaliteit of prestaties. Geen account, upload of productproef uitgevoerd.

| Bron | Gecontroleerde bevinding | Ontwerpbesluit voor CLIPVERSE |
| --- | --- | --- |
| [OpusClip score-uitleg](https://help.opus.pro/docs/article/virality-score) | Beschrijft een score van 0–99, rangschikking en de factoren hook, flow, value en trend. | Gebruik de gevraagde eigen schaal 0–100; leg componenten en tijdgebonden bewijs uit. Vermijd een claim dat de score views voorspelt. |
| [OpusClip editor](https://www.opus.pro/tools/ai-video-editor) | Presenteert onder meer reframing en captions. | Preview, uitsnede en ondertitels moeten gezamenlijk controleerbaar zijn. Geen overname van vormgeving. |
| [Eklipse](https://eklipse.gg/) | Presenteert streaminvoer, gaminghighlights, verticale bewerking en live clipping. | Toon bron- en verwerkingsstatus apart; automatisch gevonden momenten blijven reviewbaar. Claims over snelheid zijn niet onafhankelijk getest. |
| [StreamLadder handmatige captions](https://guides.streamladder.com/en/articles/16-adding-captions-manually) | Beschrijft captions toevoegen tussen bestaande segmenten en via de tijdlijn. | Maak toevoegen, corrigeren en timing aanpassen expliciete acties, ook via toetsenbord. |
| [WCAG 2.2](https://www.w3.org/TR/WCAG22/) | Toetsbare richtlijnen voor onder andere contrast, toetsenbord, focus, slepen en doelgrootte. | Ontwerpdoel WCAG 2.2 AA; onderstaande specificaties zijn nog geen conformiteitsverklaring. |

### Publieke GitHub-componenten binnen de Designer-scope

| Kandidaat | Functie, installatie en hardware | Licentie en commercieel gebruik | Onderhoud, sterkte en beperking | Advies |
| --- | --- | --- | --- | --- |
| [wavesurfer.js](https://github.com/katspaugh/wavesurfer.js) | Browserweergave van audio en selectieregio's; lokaal npm-pakket `wavesurfer.js`; geen inference-GPU vereist. | [BSD-3-Clause](https://github.com/katspaugh/wavesurfer.js/blob/main/LICENSE): commercieel gebruik mogelijk onder voorwaarden, met behoud van notices en zonder ongeoorloofde endorsement. | [Releasepagina](https://github.com/katspaugh/wavesurfer.js/releases) toont 8.1.2 als Latest tijdens controle. Exacte releasedatum niet vastgesteld. Goed voor golfvormselectie; geen video-exporter. | Geschikt als optionele tijdlijnbouwsteen; integratie middelmatig wegens videosynchronisatie en eigen toetsenbordbediening. |
| [Radix Primitives](https://github.com/radix-ui/primitives) | React UI-primitives voor bediening; lokale npm-installatie van gekozen componentpakketten binnen een React-project. Geen AI-hardware nodig. | [MIT](https://github.com/radix-ui/primitives/blob/main/LICENSE): commercieel gebruik mogelijk met behoud van copyright- en licentietekst. | Repository noemt WorkOS als beheerder; publieke issues/PR's zichtbaar. [Releases](https://github.com/radix-ui/primitives/releases) is leeg; recente onderhoudsdatum hierdoor niet bewezen. Biedt bouwstenen, geen complete editor of garantie op toegankelijkheid. | Geschikt indien Developer React kiest; integratie laag tot middelmatig, afhankelijk van styling en focusgedrag. |

[Wavesurfer-documentatie](https://wavesurfer.xyz/docs/) beschrijft installatie, Regions en beperkingen bij grote bestanden. Ontwerp daarom vooraf berekende golfvormdata en een lichte videopreview; laad geen volledige livestream in browsergeheugen. Versiegeschiktheid, dependencies en prestaties moeten bij implementatie opnieuw worden gecontroleerd. De componenten voegen geen verplichte SaaS-abonnementen toe. Het zijn aanbevelingen, geen geselecteerde of geïnstalleerde stack.

## 3. Navigatie en hoofdschermen

Vaste navigatie: **Overzicht · Bronnen · AI-activiteit · Clipbibliotheek · Instellingen**. De editor opent vanuit een clip met een teruglink die filters en scrollpositie behoudt. Geen publicatieknop in de MVP.

| Scherm | Hoofdinhoud en primaire actie |
| --- | --- |
| Overzicht | Actieve bronnen, lopende taken, clips klaar voor review, wachtrij en opslag. Primaire actie: Bron toevoegen. CPU/GPU uitsluitend bij beschikbare metingen, met meettijd. |
| Bronnen | Tabs Bestanden en Streams; watchlist zodra ondersteund. Bronkaart met invoerstatus, analysetijd, beschikbare buffer en laatste verbinding. Preview start op verzoek. |
| AI-activiteit | Werkelijke taken gegroepeerd per bron; rol, huidige fase, laatste gebeurtenis en fout/herstelactie. Details tonen taak-ID en gebruikte modelversie. |
| Clipbibliotheek | Filter op bron, reviewstatus, scorebeschikbaarheid en exportstatus; sortering op potentieel of tijd. Reviewpaneel met player, transcript, score en brongegevens. |
| Editor | Verticale preview, transcript, tijdlijn en instellingen voor uitsnede, captions en audio. Primaire actie: Exporteren. |
| Instellingen | Taal NL/EN, kwaliteit, opslaglimiet, gelijktijdige taken, modellen, scoregrens en exportdefaults. Niet beschikbare opties met reden. |

Lege bibliotheek: “Nog geen clips. Voeg een video toe om de eerste analyse te starten.” Na analyse zonder kandidaten: “Geen geschikte momenten gevonden met deze instellingen”, met gebruikte detectiemethoden en de optie instellingen aan te passen. Toon geen voorbeeldclips alsof het echte resultaten zijn.

## 4. Invoer en gebruikersroute

1. **Bron toevoegen:** kies “Lokaal videobestand” of “Stream- of VOD-URL”. Toon alleen werkelijk ondersteunde bronnen als uitvoerbaar. Lokale verwerking krijgt duidelijke tekst over de feitelijke opslaglocatie; geen cloudclaim zonder implementatiebewijs.
2. **Brongegevens:** naam, taal Automatisch/Nederlands/Engels, rechtenstatus Eigen opname/Toestemming/Licentie/Onbekend, rechthebbende en optionele toelichting of bewijsverwijzing. Een URL is geen bewijs van toestemming. Bij onbekende rechten bron bewaren, analyse pas na vastlegging van bevoegd gebruik.
3. **Voorcontrole:** toon leesbaarheid, duur indien bekend, resolutie, audiobeschikbaarheid, benodigde componenten en opslagruimte indien gemeten. Bij fout concrete herstelactie, bijvoorbeeld “Geen audiotrack gevonden; spraakanalyse niet beschikbaar”.
4. **Analyseren:** toon afzonderlijke fasen Inlezen, Transcriberen, Analyseren, Kandidaten samenstellen en Preview maken. Eerste bruikbare kandidaten mogen zichtbaar worden terwijl verdere analyse doorloopt.
5. **Beoordelen:** bekijk context voor/na het moment, lees score-uitleg, pas clip aan en keur goed of af. Afwijzen verwijdert geen bronbestand en kan ongedaan worden gemaakt.
6. **Exporteren:** bevestig formaat, ondertitels en actuele revisie; volg render en uitvoercontrole. Download verschijnt pas wanneer het bestand werkelijk beschikbaar is.

```mermaid
flowchart LR
  A[Bron toevoegen] --> B[Broncontrole en rechten]
  B --> C[Echte analysevoortgang]
  C --> D[Kandidaten en bewijs]
  D --> E[Clipreview]
  E --> F[Tijden en captions bewerken]
  F --> G[Export en kwaliteitscontrole]
  G --> H[MP4 downloaden]
  E --> I[Afwijzen met hersteloptie]
```

Dit is een gebruikersstroom, geen technisch architectuurdiagram.

## 5. Visuele richting

Karakter: een professionele montagetafel met rustige panelen, heldere typografie en één violet accent. Geen decoratieve dashboards die de video verdringen. Logo voorlopig als typografisch woordmerk CLIPVERSE; geen beeldassets nodig voor deze fase.

| Ontwerptoken | Voorstel |
| --- | --- |
| Achtergrond / paneel / verhoogd paneel | `#0B0D12` / `#141923` / `#1C2432` |
| Primaire / secundaire tekst | `#F3F5F9` / `#B6C0D0` |
| Primaire actie / tekst daarop | `#B5A2FF` / `#0B0D12` |
| Succes / waarschuwing / fout | `#76D9AD` / `#FFD27A` / `#FF9B9B`, steeds met tekst en icoon |
| Focus | Solide 2 px `#D8CBFF`, 2 px afstand; op lichte knoppen donkere binnenrand |
| Lettertype | Lokale systeemfonts, Segoe UI op Windows; monospace voor tijdcodes |
| Typografie | Basis 16 px/24 px; metadata 14 px/20 px; koppen 24–32 px |
| Ritme | 4 px basis; panelen 16–24 px padding; radius 10 px; minimale schaduw |
| Beweging | 120–180 ms overgang; respecteer reduced motion; geen permanent pulserende agentavatars |

Desktop vanaf 1200 px: navigatie 216 px, werkvlak flexibel. Editor: transcript circa 300 px, centrale preview flexibel, instellingen circa 280 px; onderaan tijdlijn. Tussen 768 en 1199 px: inklapbare navigatie, instellingen in tabpaneel. Onder 768 px: één kolom, preview boven tabs Transcript/Instellingen/Tijdlijn. Tijdlijn mag gericht horizontaal scrollen; overige bediening blijft bereikbaar bij zoom.

## 6. Review en scorepresentatie

Clipkaart: echte thumbnail met afspeelknop, voorgestelde titel, bron, originele tijdcode, duur, reviewstatus en score indien berekend. Geen autoplay in het raster. Scores heten **Geschat clip-potentieel** met vaste toelichting: “Redactionele inschatting; geen garantie op bereik of inkomsten.”

Scorepaneel bevat component, waarde of Niet beoordeeld, korte reden, bewijsfragment en bronmodaliteit. Openingskracht, verhaal/context, entertainment/emotie, publieksreactie, visuele helderheid en herbekijkpotentieel kunnen zichtbaar zijn wanneer de analysemethode ze werkelijk levert. Ontbrekende chat wordt “Chat niet beschikbaar”, geen score 0. Toon welke modaliteiten zijn gebruikt en of de beoordeling voorlopig is. Vermijd een verzonnen betrouwbaarheidspercentage. Voorlopige scores uit verschillende analyseprofielen niet zonder waarschuwing als gelijkwaardig rangschikken.

Elke verklaring verwijst naar transcript of videomoment; aanklikken zoekt dat moment op. Geen ongefundeerde tekst zoals “Iedereen lacht” als alleen een audiopiek is gemeten. Trend, originaliteit en retentie blijven Niet beoordeeld zolang betrouwbare invoer ontbreekt. Definitieve scoreformule en calibratie zijn verantwoordelijkheid van Analist en Developer.

Bronpaneel bewaart oorspronkelijke URL of bestandsnaam, streamer, originele tijdspanne, rechtenstatus en gewenste naamsvermelding. “Goedgekeurd” betekent redactioneel beoordeeld; het betekent niet automatisch geschikt voor monetisatie. Geen juridisch of monetisatie-oordeel uit een vormgevingslabel afleiden.

## 7. Editor en export

De tijdlijn toont originele brontijd; de player toont daarnaast de afspeeltijd binnen de clip. Start/eind hebben velden in `uu:mm:ss.mmm`, sleepgrepen én knoppen om te verschuiven. Grenzen blijven binnen beschikbare media; eind moet na start liggen. Streefduur 15/30/45/60/90 seconden, eigen duur of AI-keuze is een voorkeur. Contextbehoud krijgt voorrang; meld wanneer de gekozen clip langer is.

Transcriptregels hebben start, eind, tekst en eventuele markering “Controleer transcript”. Selecteren zoekt de video op. Correctie van tekst verwijdert geen video. Segmenten toevoegen, splitsen en samenvoegen, undo/redo en terugzetten naar gegenereerde versie zijn expliciete bewerkingen. Woordanimatie alleen bij echte woordtimings; anders captions per segment. Tekstwijzigingen die timing ongeldig maken krijgen een heruitlijningsactie of vallen zichtbaar terug op segmentweergave.

Uitsnede: 9:16 standaard; handmatig positioneren, passend beeld met achtergrond en later facecam/gameplay-split. Automatische tracking alleen beschikbaar als de backend dit werkelijk levert. Toon bron naast uitsnede bij correcties en bied Reset aan. Geen automatische zoom, sound effects of stilteknip als standaard: begin met beeld, verstaanbare audio en leesbare captions.

Captionstijl: maximaal twee regels als uitgangspunt, rustige lichte letters op donkere achtergrond, accent op huidig woord optioneel. Beginvoorstel voor 1080×1920: 56 px, regelhoogte 1,15; controle op kleine schermen bepaalt uiteindelijke grootte. Overlay voor veilige plaatsing is instelbaar; een voorlopig intern raster met 10% zijmarge en 15% boven/onder is géén gegarandeerde platform-safe-zone. Platforminterfaces variëren; controle blijft nodig.

Wijzigingen slaan op als nieuwe bewerkingsrevisie. Toon Opslaan…, Opgeslagen of Opslaan mislukt op basis van antwoord van de backend. Een wijziging na export markeert het oude bestand als “Eerdere versie”; nooit stilzwijgend het vorige bestand als actuele export downloaden.

Exportdialoog: MP4, 1080×1920, duur, frame rate, captions ingebrand aan/uit en optioneel SRT indien ondersteund. Vergroot een lage bronresolutie alleen met zichtbare melding; 1080p-uitvoer garandeert geen extra detail. Preview heet “Bewerkingspreview”; na render bied de werkelijke export aan ter controle van uitsnede, timing en audio.

## 8. Echte activiteit: benodigd gegevenscontract

Dit zijn vereisten voor de interface, geen vastgestelde API of database.

| Weergave | Benodigde backendgegevens | Gedrag bij ontbrekende gegevens |
| --- | --- | --- |
| Taakvoortgang | job_id, source_id, stage, status, completed_units, total_units, unit, updated_at | Alleen fase en verstreken tijd; geen verzonnen percentage of ETA |
| AI-activiteit | service/rol, job_id, event_id, taakomschrijving, gebeurtenistijd, status | “Niet gestart”, “Niet beschikbaar” of “Status onbekend” |
| Livestream | verbinding, laatste media-ontvangst, analysepositie, bufferbegin/einde | Toon onderbreking en laatste bevestigde tijd; niet blijven doen alsof live |
| Clipscore | scoreversie, componenten, bewijs, gebruikte signalen, ontbrekende signalen | “Nog niet beoordeeld” |
| Export | clip_id, revision_id, renderstatus, validatiestatus, bestandbeschikbaarheid | Download uitgeschakeld met concrete reden |
| Resources | gemeten waarde, eenheid, meettijd en meetbron | “Niet gemeten”; nooit fictieve GPU-belasting |

Taakstatussen: Wacht, Bezig, Pauze aangevraagd, Gepauzeerd, Annulering aangevraagd, Geannuleerd, Mislukt, Gereed. Ondersteunt een fase geen pauze, toon de reden en bied annuleren aan. Streamopname pauzeren en analyse pauzeren zijn aparte acties: leg uit of nieuwe beelden verloren gaan of de buffer doorloopt. Stoppen behoudt bestaande clips.

Bij uitblijvende updates boven een geconfigureerde heartbeatgrens: “Verbinding met verwerking onderbroken; laatste update …”. Geen automatische conclusie dat de taak gefaald is. Na reconnect actuele toestand ophalen en gebeurtenissen op ID ontdubbelen. Bekende VOD-duur maakt fasevoortgang mogelijk; een eindeloze livestream heeft geen totaalpercentage. Bij onvoldoende opslag: pauzeer nieuwe opname volgens backendbeleid en bied opslagbeheer; wis nooit stilzwijgend goedgekeurde clips.

Agentvisualisatie: compact pictogram per rol met statuswoord; korte activiteitsovergang alleen bij een echte gebeurtenis. Uitgebreide histories op verzoek. Geen verzonnen agentgesprekken of zichtbare interne modelredeneringen; alleen taakgegevens, resultaten en beknopte selectie-uitleg.

## 9. Toegankelijkheid en te valideren scenario's

Doel conform [WCAG 2.2](https://www.w3.org/TR/WCAG22/): tekstcontrast minimaal 4,5:1 voor gewone tekst en 3:1 voor grote tekst; relevante bediening en grafische grenzen 3:1. Touchbediening bij voorkeur 44×44 CSS-pixels, minimaal rekening houden met AA-doelgrootte van 24×24 en toegestane uitzonderingen. Geen betekenis alleen via kleur. Alle sleepacties krijgen een alternatief; focus blijft zichtbaar en wordt niet door panelen afgedekt. Statusmeldingen via bescheiden live region, niet elke voortgangstick aankondigen. Modals beheren focus en keren terug naar hun opener. Videos starten niet automatisch met geluid.

| Acceptatiescenario voor Developer/Tester | Verwacht resultaat | Uitgevoerd? |
| --- | --- | --- |
| Lege start en import per toetsenbord | Bron toevoegen bereikbaar; duidelijke labels en foutfocus | Nee |
| Analyse zonder totaalduur of chat | Geen neppercentage; ontbrekende chat expliciet | Nee |
| Verbinding valt weg en komt terug | Verouderde status zichtbaar; herstel zonder dubbele taken | Nee |
| Geen kandidaat of mislukte transcriptie | Specifieke uitleg; retry behoudt bestaande resultaten | Nee |
| NL/EN-caption corrigeren en trimmen | Tijden geldig, wijzigingen opgeslagen, export gebruikt juiste revisie | Nee |
| Context buiten rolling buffer | Niet selecteerbaar; uitlegbaar waarom uitbreiding ontbreekt | Nee |
| CPU-profiel zonder GPU | Alleen gemeten resources; geen GPU-activiteit voorgespiegeld | Nee |
| Render faalt of export is oud | Geen actuele downloadclaim; herstelactie en revisielabel | Nee |
| 200% zoom, 320 CSS-pixels, reduced motion | Bediening bruikbaar, geen bedekte focus, animatie gereduceerd | Nee |
| Echte 9:16-export op klein scherm | Captions leesbaar, gezicht/actie behouden, audio en timing gecontroleerd | Nee |

## 10. Overdracht, controles en beperkingen

Afgerond: publieke broncontrole, vergelijking van twee UI-bouwstenen, schermstructuur, gebruikersstroom, visuele tokens, statuscontract, editorinteracties en acceptatiescenario's. Eigen bestand: `DESIGNER_CLIPVERSE.md`.

Uitgevoerde controles: projectmap gelezen; genoemde publieke pagina's geopend; GitHub-licentieteksten en releasepagina's gecontroleerd. Geen screenshots, interactieve prototypes, contrastmetingen, gebruikerstests of end-to-endtests uitgevoerd. De tests hierboven zijn een overdrachtsplan, geen geslaagde testresultaten. Onderhoudsdata zijn waar niet vastgesteld expliciet onzeker; productclaims zijn geen onafhankelijke benchmarks.

Eerstvolgende overdracht: Commander bepaalt MVP-capabilities; Developer koppelt daadwerkelijke statussen, revisies en mediabeschikbaarheid; Tester voert de scenario's uit met geautoriseerde beelden. Designer beoordeelt daarna de gerealiseerde responsive layout, focus, captions en uitvoerpreview. Geavanceerde tracking, split-screen, resourceprofielen en watchlists worden pas bruikbaar gepresenteerd na werkende backendondersteuning.

Geen implementatie, accountverbinding, publicatie of systeemwijziging uitgevoerd. Verdere pipeline-, hardware- en monetisatieonderzoeken behoren niet tot deze Designerbijdrage.
