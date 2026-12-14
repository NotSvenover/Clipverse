# Publiceren vanuit CLIPVERSE

De studio blijft lokaal op http://127.0.0.1:3212 draaien. Start de nieuwe serverversie pas wanneer lopende taken zijn afgerond. Een export veroorzaakt geen upload. Alle bestaande functies blijven zonder account beschikbaar.

## Handmatig

Open een actuele MP4 via **Publiceren** in de editor of bibliotheek. Controleer het beeld en vul de tekst in. Gebruik bij de gewenste dienst **MP4 downloaden**, **Tekst kopiëren** en de link naar de officiële uploadpagina. Handel de upload zelf af. CLIPVERSE heeft geen inzicht in handmatige uploads.

## Optionele API-configuratie voor de eigenaar van de app

1. **YouTube** · Activeer YouTube Data API v3 in Google Cloud, configureer het toestemmingsscherm, voeg waar nodig testgebruikers toe en maak een OAuth-client voor desktop. De loopback-redirect is `http://127.0.0.1:3212/oauth/youtube`. De studio gebruikt `https://www.googleapis.com/auth/youtube.upload` voor upload en `https://www.googleapis.com/auth/youtube.readonly` voor kanaalkeuze en status. Controleer verificatie, quota en kanaalbeperkingen. Volgens de [revisiegeschiedenis](https://developers.google.com/youtube/data/revision_history) is de oude algemene privébeperking voor ongeverifieerde projecten opgeheven. Toegang en indeling als Short blijven aan YouTube.
2. **TikTok** · Registreer een desktop-app met Login Kit en Content Posting API. Registreer exact `http://127.0.0.1:3212/oauth/tiktok`. Vraag `user.info.basic` voor weergavenaam en avatar en `video.upload` voor inboxoverdracht. De basisrechten geven geen gebruikersnaam. Zonder goedkeuring blijft de handmatige route beschikbaar. De [richtlijnen voor delen](https://developers.tiktok.com/doc/content-sharing-guidelines) sluiten een privéhulpmiddel voor eigen accounts uit als beoogd gebruik van Direct Post. Daarom biedt deze studio geen Direct Post aan.
3. Sluit de studio na afronding van alle taken. Voer alleen voor de gewenste dienst in de projectmap `node scripts/setup-account.js youtube` of `node scripts/setup-account.js tiktok` uit. Vul de gegevens van de eigen app uitsluitend in het lokale venster in. Bevestig toegang alleen wanneer die echt is toegestaan. De bevestiging is een lokale verklaring. Alleen de dienst kan de daadwerkelijke toegang bepalen. Ontkoppel vóór het vervangen van een bestaande registratie.
4. De configuratie en tokens worden bij gebruik via Windows DPAPI (CurrentUser) versleuteld onder `%LOCALAPPDATA%\Clipverse\Accounts`. Deel geen clientgeheimen en distribueer deze bestanden niet. Start de studio en ga naar **Instellingen → Accounts**. Kies **Koppelen**. Rond binnen vijf minuten de officiële toestemming af, keer terug naar de studio en kies **Accounts vernieuwen** en **Verbinding testen**.
5. Bij ontkoppeling verwijdert de studio lokaal de accounttokens en probeert de diensttoegang in te trekken. De app-registratie blijft bewaard. Controleer bij een fout ook de appmachtigingen bij de dienst. Eerdere uploads en de lokale geschiedenis blijven bestaan.

## Controle en herstel

- **Concept opslaan** bewaart teksten en keuzes in lokale SQLite. Controleer na opnieuw openen de actuele MP4 en het gekozen account. Kies expliciet de doelgroep en zichtbaarheid voor YouTube. Controleer betaalde promotie en synthetische inhoud. TikTok ontvangt uitsluitend de MP4. Kies alle publicatie-instellingen en vermeldingen zelf in TikTok.
- **Bestemmingen controleren** maakt een eenmalige bevestiging voor twee minuten. Bekijk de samenvatting, geef toestemming en kies **Nu verzenden**. Een gewijzigde export of bewerkt concept vereist nieuwe controle. De studio vergelijkt de inhoud per bestandsdeel tijdens overdracht.
- Bij een onduidelijke uitkomst wordt dezelfde MP4 voor hetzelfde platformaccount geblokkeerd, ook vanuit een andere clip met identieke bestandsinhoud. Raadpleeg de geschiedenis van de oorspronkelijke overdracht en **Status controleren** als een platform-ID is ontvangen. Controleer anders de dienst zelf. De studio start na onderbreking geen nieuwe verzending en hervat geen afgebroken sessie. Stoppen kan al ontvangen gegevens niet terughalen.
- Bij gedeeltelijk succes kun je de geslaagde bestemming uitvinken en alleen een aantoonbaar geweigerde overdracht opnieuw bevestigen. TikTok-inboxoverdracht is geen publicatie.

## Technische bronnen

[Google desktop OAuth](https://developers.google.com/identity/protocols/oauth2/native-app) · [videos.insert](https://developers.google.com/youtube/data/reference/rest/v3/videos/insert) · [YouTube resumable protocol](https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol) · [Shorts](https://support.google.com/youtube/answer/15424877) · [TikTok desktop OAuth](https://developers.tiktok.com/doc/login-kit-desktop) · [TikTok-tokenbeheer](https://developers.tiktok.com/doc/oauth-user-access-token-management) · [Inbox](https://developers.tiktok.com/doc/content-posting-api-reference-upload-video) · [Bestandsoverdracht](https://developers.tiktok.com/doc/content-posting-api-media-transfer-guide) · [Verwerkingsstatus](https://developers.tiktok.com/doc/content-posting-api-reference-get-video-status)

## Lokale controles

De regressiesuite draait met `node --test --test-isolation=none test/*.test.js`. De aanvullende controle `node test/publish-local.js` gebruikt de bestaande lokale LinkeDOM-installatie onder test-output en een FFmpeg-testpatroon. De Windows-test in `test/publish-vault.ps1` gebruikt alleen tijdelijke testwaarden in de projectmap. De uitgebreide Edge-test staat in `test/quick-browser.js`. Echte platformtoegang, toestemmingsschermen, uploads en publicaties zijn niet getest.
