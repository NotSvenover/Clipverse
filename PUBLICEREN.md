# Publiceren vanuit CLIPVERSE

De studio blijft lokaal op http://127.0.0.1:3212 draaien. Start de nieuwe serverversie pas wanneer lopende taken zijn afgerond. Een export veroorzaakt geen upload. Alle bestaande functies blijven zonder account beschikbaar.

## Handmatig

Open een actuele MP4 via **Publiceren** in de editor of bibliotheek. Controleer het beeld en vul de tekst in. Gebruik bij de gewenste dienst **MP4 downloaden**, **Tekst kopiëren** en de link naar de officiële uploadpagina. Handel de upload zelf af. CLIPVERSE heeft geen inzicht in handmatige uploads.

## Optionele API-configuratie voor de eigenaar van de app

1. **YouTube** · Activeer YouTube Data API v3 in Google Cloud, configureer het toestemmingsscherm, voeg waar nodig testgebruikers toe en maak een OAuth-client voor desktop. De loopback-redirect is `http://127.0.0.1:3212/oauth/youtube`. De studio gebruikt `https://www.googleapis.com/auth/youtube.upload` voor upload en `https://www.googleapis.com/auth/youtube.readonly` voor kanaalkeuze en status. Controleer verificatie, quota en kanaalbeperkingen. Controleer of je project niet-private uploads mag doen en of een audit nodig is. Toegang en indeling als Short blijven aan YouTube.
2. **TikTok** · Registreer een desktop-app met Login Kit en Content Posting API. Registreer exact `http://127.0.0.1:3212/oauth/tiktok`. Vraag `user.info.basic` voor weergavenaam en avatar en `video.upload` voor inboxoverdracht. De basisrechten geven geen gebruikersnaam. Zonder goedkeuring blijft de handmatige route beschikbaar. De [richtlijnen voor delen](https://developers.tiktok.com/doc/content-sharing-guidelines) sluiten een privéhulpmiddel voor eigen accounts uit als beoogd gebruik van Direct Post. Daarom biedt deze studio geen Direct Post aan.
3. Sluit de studio na afronding van alle taken. Voer alleen voor de gewenste dienst in de projectmap `node scripts/setup-account.js youtube` of `node scripts/setup-account.js tiktok` uit. Vul de gegevens van de eigen app uitsluitend in het lokale venster in. Bevestig toegang alleen wanneer die echt is toegestaan. De bevestiging is een lokale verklaring. Alleen de dienst kan de daadwerkelijke toegang bepalen. Ontkoppel vóór het vervangen van een bestaande registratie.
4. De configuratie en tokens worden bij gebruik via Windows DPAPI (CurrentUser) versleuteld onder `%LOCALAPPDATA%\Clipverse\Accounts`. Deel geen clientgeheimen en distribueer deze bestanden niet. Start de studio en ga naar **Instellingen → Accounts**. Kies **Koppelen**. Rond binnen vijf minuten de officiële toestemming af, keer terug naar de studio en kies **Accounts vernieuwen** en **Verbinding testen**.
5. Bij ontkoppeling verwijdert de studio lokaal de accounttokens en probeert de diensttoegang in te trekken. De app-registratie blijft bewaard. Controleer bij een fout ook de appmachtigingen bij de dienst. Eerdere uploads en de lokale geschiedenis blijven bestaan.

## Controle en herstel

- **Concept opslaan** bewaart teksten en keuzes in lokale SQLite. Controleer na opnieuw openen de actuele MP4 en het gekozen account. Kies expliciet de doelgroep en zichtbaarheid voor YouTube. Controleer betaalde promotie en synthetische inhoud. TikTok ontvangt uitsluitend de MP4. Kies alle publicatie-instellingen en vermeldingen zelf in TikTok.
- **Dit item controleren** maakt een eenmalige bevestiging voor twee minuten. Bekijk de samenvatting, geef toestemming en kies de actie die bij de bestemming hoort. Een gewijzigde export of bewerkt concept vereist nieuwe controle. De studio vergelijkt de inhoud per bestandsdeel tijdens overdracht.
- Bij een onduidelijke uitkomst wordt dezelfde MP4 voor hetzelfde platformaccount geblokkeerd, ook vanuit een andere clip met identieke bestandsinhoud. Raadpleeg de geschiedenis van de oorspronkelijke overdracht en **Status controleren** als een platform-ID is ontvangen. Controleer anders de dienst zelf. De studio start na onderbreking geen nieuwe verzending en hervat geen afgebroken sessie. Stoppen kan al ontvangen gegevens niet terughalen.
- Bij gedeeltelijk succes kun je de aantoonbaar geweigerde overdracht afzonderlijk opnieuw bevestigen. TikTok-inboxoverdracht is geen publicatie.

## Technische bronnen

### Audit en mogelijkheden

Bibliotheek en editor openen beide `openPublication` in `public/planner.js`. De planner opent hetzelfde formulier voor opgeslagen concepten en opdrachten. `lib/planner.js` bewaart conceptversies en bevestigingen. `lib/publish.js` verstuurt de gecontroleerde MP4 en verwerkt de platformstatus. `lib/accounts.js` verzorgt desktop-OAuth via PKCE en gebruikt de bestaande Windows-kluis. Er is één gekoppeld account per platform.

| Instelling | YouTube Shorts | TikTok-inbox |
| --- | --- | --- |
| Tekst | Titel en beschrijving met hashtags gaan mee | Tekstvoorstel kopiëren en in TikTok invullen |
| Privacy en verklaringen | Zichtbaarheid, doelgroep voor kinderen, betaalde promotie en synthetische inhoud gaan mee | Stel zichtbaarheid, doelgroep en verklaringen in TikTok in |
| Reacties en interacties | Reactie-instellingen beheren in YouTube Studio | Reacties, Duet en Stitch beheren in TikTok |
| Omslag | Kies een frame en download dit als JPEG. Google ondersteunt aangepaste Shorts-miniaturen via `thumbnails.set` na verwerking. CLIPVERSE laat toepassing over aan YouTube Studio | Gebruik het framevoorstel als referentie voor de keuze in TikTok |
| Planning | Privé-upload, daarna publicatie via `status.publishAt` met planningsrechten | Lokale herinnering of getimede inboxlevering. Open de melding en rond plaatsing zelf af in TikTok |

[YouTube video-instellingen](https://developers.google.com/youtube/data/reference/rest/v3/videos) · [YouTube Shorts-miniaturen](https://developers.google.com/youtube/data/reference/rest/v3/thumbnails/set) · [TikTok-inbox](https://developers.tiktok.com/docs/en/content-posting-api-reference-upload-video/) · [TikTok desktop Login Kit](https://developers.tiktok.com/docs/en/login-kit-desktop) · [TikTok-scopes](https://developers.tiktok.com/docs/en/tiktok-api-scopes)

Bij een bevestigde TikTok-status `FAILED` met reden `internal` kan de gebruiker de poging opnieuw beoordelen zolang er geen inboxlevering of publicatie is waargenomen. Een nieuwe poging vereist opnieuw expliciete goedkeuring. Beleid- en autorisatiefouten krijgen geen automatische herpoging. Bij een onzekere uitkomst blijft de combinatie van bestandshash, platform en account geblokkeerd. Controleer de bestaande poging via haar platform-ID of controleer de dienst zelf als het ID ontbreekt. [TikTok-status en herpogingen](https://developers.tiktok.com/docs/en/content-posting-api-track-post-status)

[Google desktop OAuth](https://developers.google.com/identity/protocols/oauth2/native-app) · [videos.insert](https://developers.google.com/youtube/data/reference/rest/v3/videos/insert) · [YouTube resumable protocol](https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol) · [Shorts](https://support.google.com/youtube/answer/15424877) · [TikTok desktop OAuth](https://developers.tiktok.com/doc/login-kit-desktop) · [TikTok-tokenbeheer](https://developers.tiktok.com/doc/oauth-user-access-token-management) · [Inbox](https://developers.tiktok.com/doc/content-posting-api-reference-upload-video) · [Bestandsoverdracht](https://developers.tiktok.com/doc/content-posting-api-media-transfer-guide) · [Verwerkingsstatus](https://developers.tiktok.com/doc/content-posting-api-reference-get-video-status)

## Lokale controles

De regressiesuite draait met `node --test --test-isolation=none test/*.test.js`. De aanvullende controle `node test/publish-local.js` gebruikt de bestaande lokale LinkeDOM-installatie onder test-output en een FFmpeg-testpatroon. De Windows-test in `test/publish-vault.ps1` gebruikt alleen tijdelijke testwaarden in de projectmap. De uitgebreide Edge-test staat in `test/quick-browser.js`. Echte platformtoegang, toestemmingsschermen, uploads en publicaties zijn niet getest.

## Publicatieplanner

Gebruik **Bibliotheek → Publicatieplanner** voor lijst en maandkalender. Open **Publiceren** bij een actuele MP4 of **Selectie inplannen** voor meerdere clips. Start de nieuwe versie zodra lopende studio-opdrachten klaar zijn. Er zijn geen nieuwe pakketten nodig.

### Concepten

- De studio maakt direct twee bewerkbare SQLite-concepten per clip. Er wordt geen opdracht aangemaakt totdat je per bestemming de controle, het toestemmingsvak en de definitieve actie hebt afgerond. Een ticket geldt twee minuten, voor één account, bestemming, revisie, bestandshash, conceptversie en moment.
- De lokale tekstvoorstellen gebruiken clipondertitels of opgeslagen transcriptregels binnen de gekozen segmenten, clipnaam, bronnaam en beschikbare maker. Ze selecteren citaten en trefwoorden. Nederlands en Engels zijn beschikbaar voor de begeleidende tekst. Citaten en namen blijven in de brontaal. Zonder transcript is de inhoud beperkt tot beschikbare metadata. Controleer feiten, transcriptiefouten, taal en rechten.
- FFmpeg beoordeelt maximaal twaalf verkleinde frames op detail en overbelichting of onderbelichting. Het resultaat wordt per export bewaard. Bij ontbrekende analyse gebruikt de studio de piekpositie of een tijd binnen de clip. Er is geen objectherkenning. Controleer het voorgestelde beeld met **Bekijk omslag**.
- Handmatige wijzigingen blijven vergrendeld bij opnieuw voorstellen en bulkbewerkingen. **Opnieuw voorstellen** bij één veld vervangt bewust de eigen waarde. Per gekoppeld account kun je expliciet voorkeuren opslaan. Een playlistnaam wordt alleen voorgesteld bij een overeenkomst met het ingestelde trefwoord. Categorie 20 is het voorstel voor herkenbare gameonderwerpen, anders 22. Controleer de categorie-ID voor je kanaal. Playlist en omslag pas je zelf toe.
- De bestaande kluis beheert één gekoppeld account per platform. Het expliciet gekozen account wordt vóór overdracht opnieuw gecontroleerd. De DPAPI-opslag is ongewijzigd. De lokale database bevat leesbare concepten, kanaalgegevens en historie. Deel deze database niet.

### Tijd en bediening

- Alle tijden zijn Europe/Amsterdam. Bij een dubbele wintertijd kies je UTC+2 of UTC+1. De ontbrekende tijd in maart is ongeldig. Controleer de systeemklok. **Moment ook voor ander platform** kopieert de tijd. Je keurt elk platform apart goed.
- De eerste vrije suggestie is 19.00 uur. **Wekelijkse tijdsloten** bewaart dagen en tijden in deze browser. Kies een aantal per dag en controleer de verdeling. De studio slaat bezette en dubbelzinnige tijden over en houdt handmatig gekozen momenten vast. Beide platforms krijgen voor dezelfde clip hetzelfde voorstel. Het rooster maakt geen terugkerende uploads aan.
- Bewerken trekt de lokale goedkeuring voor wachtende opdrachten in. Een reeds overgedragen video of extern geaccepteerde planning blijft bij de dienst bestaan. Gebruik daarvoor **Verzetten** of **Annuleren** en controleer de uitkomst. Een gewijzigd lokaal concept kan de externe metadata niet vervangen. Dezelfde MP4 kan bij een onzekere uitkomst niet nogmaals naar hetzelfde account.
- Lokale herinneringen verschijnen in de geopende studio en blijven tot afhandeling zichtbaar. Houd de pc en de server actief. Bij herstart verschijnt een gemiste herinnering alsnog. Voor een gemiste inboxlevering moet je een nieuw moment kiezen en opnieuw goedkeuren. De studio biedt geen Windows-achtergrondservice.

### Platformgedrag

**YouTube** vereist voor planning naast de bestaande rechten de optionele scope `https://www.googleapis.com/auth/youtube.force-ssl`. Gebruik **Instellingen → Accounts → Koppelen met planningsbeheer** alleen als het project de benodigde toegang heeft. Dit recht maakt ook beheer van bestaande video's mogelijk. De planner gebruikt het alleen voor de eigen ingestuurde video. Bevestig niet-private toegang uitsluitend als de projectstatus dit toelaat. CLIPVERSE kan de auditstatus niet onafhankelijk vaststellen.

Een geplande video gaat na goedkeuring direct als nieuwe privé-upload naar YouTube. De studio controleert kanaal, privéstatus en tijd, verstuurt [status.publishAt](https://developers.google.com/youtube/v3/docs/videos#status.publishAt) met de privéstatus via [videos.update](https://developers.google.com/youtube/v3/docs/videos/update) en leest de planning terug. Houd de studio actief tot **Gepland bij YouTube** verschijnt. Daarna voert YouTube de planning uit. Een privé-upload zonder bevestigde planning kan achterblijven. Controleer die in Studio. Annuleren beoogt de video privé te laten en verwijdert geen bestand. Na bevestigde annulering beheer je die bestaande upload in YouTube Studio. Bij een afwijkende tijd, verlopen afspraak of onbekende uitkomst controleer je de dienst zelf. De planner start geen tweede upload.

**TikTok** gebruikt uitsluitend de [inboxroute](https://developers.tiktok.com/doc/content-posting-api-reference-upload-video) met goedgekeurd `video.upload` of een lokale herinnering. De geselecteerde minuut is het venster waarin de overdracht moet beginnen. Accountcontrole, bestandstoegang en verbinding moeten dan beschikbaar zijn. Na afloop volgt geen automatische inhaalactie. De ontvanger kiest de daadwerkelijke tekst, interacties, zichtbaarheid en verklaringen in TikTok. Een geleverde inboxvideo kan CLIPVERSE niet terughalen. **Afronden in TikTok** betekent dat de gebruiker nog zelf moet handelen.

De server controleert wachtende taken om de vijf seconden en leest niet-afgeronde externe resultaten met een platform-ID periodiek opnieuw uit. Een inboxmoment dat tijdens een herstart of onderbreking is verstreken, vereist nieuwe goedkeuring, ook binnen de oorspronkelijke minuut. **Status controleren** vraagt direct een nieuwe meting aan. Bij ontbrekende ID na verbindingsverlies is handmatige controle vereist. Ontkoppelen trekt lokale wachttaken voor dat account in en annuleert geen YouTube-planning.

## Publicatiekalender

Open **Kalender** in Studio. Per dag staan TikTok en YouTube naast elkaar. Op kleine schermen staan de platforms onder elkaar. Kies een datum of platform om te filteren. **Vanaf vandaag** verbergt oudere dagen. **Lokale planner** beheert de bestaande lokale taken.

**Bekijken en wijzigen** toont de lokale montage als die beschikbaar is. Een voorstel wordt alleen lokaal opgeslagen. Het verandert geen publicatietijd bij een platform. Open Studio voor direct beheer of kopieer de opdracht voor Codex en laat de wijziging na controle uitvoeren. Bij een verstreken tijd blijft de uitkomst onbekend tot de volgende controle.

### Handmatig bijwerken via Codex

Lees voor een synchronisatie de bestaande lokale GET /api/calendar en vergelijk op publicatie-ID met de actuele vidIQ-planning en ingelogde Studio-overzichten. Controleer de tijden in Europe/Amsterdam. Houd een platform-ID apart van de vidIQ-publicatie-ID. Behoud de stabiele id bij een verhuizing en controleer bij dubbele vermeldingen ook account, titel en tijd. Bewaar eerdere en onzekere afspraken. Een ontbrekende tijd bij YouTube betekent geen annulering. Een vidIQ-upload bewijst geen openbare publicatie.

Ververs alleen op verzoek het lokale, door Git genegeerde data/calendar.json. Schrijf eerst een tijdelijk bestand en vervang het origineel pas na validatie. Het object bevat checkedAt als ISO-tijd en rows met id, platform (TikTok of YouTube), name, at als ISO-tijd met offset, status, title, text, privacy en indien bekend clip, videoId, postId, tags, category en comments. Gebruik partial bij ontbrekende gegevens. Gebruik studio voor een geverifieerde afspraak, vidiq voor de externe wachtrij, uploaded voor een upload met onbevestigde tijd en draft voor een concept. Bewaar geen toegangscodes. Voorstellen blijven in SQLite en worden na een import gemarkeerd voor hercontrole.

Klik **Lokale gegevens herladen** na het bijwerken. Er is geen achtergrondkoppeling met Codex. Een synchronisatie verstuurt of annuleert geen posts.
