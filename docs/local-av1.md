# Lokale AV1-beeldanalyse op Windows

De offline beeldanalyse kan op Windows x64 een bestaande, gecontroleerde FFmpeg-uitgave gebruiken met libdav1d en op geschikte systemen de NVIDIA-videodecoder. Clipverse installeert, verplaatst en downloadt hiervoor niets. De controle gebeurt bij de analyse op één beeld per seconde en bij de twee gerichte beeldcontroles voor een mogelijke staande opname binnen een breed beeld.

## Instellingen

| Omgevingsvariabele van het Clipverse-proces | Gedrag |
|---|---|
| Geen instelling | Controleert alleen het bekende bestand `%LOCALAPPDATA%\Medal\recorder-2651.4580.1\ffmpeg7.exe` tijdens analyse. Geen mapscan of zoekactie op PATH. |
| `CLIPVERSE_AV1_FFMPEG` | Een absoluut lokaal pad naar dezelfde goedgekeurde binary, ook buiten de oorspronkelijke map. De bestandsnaam mag verschillen. Een ongeldige keuze schakelt de versnelling uit. |
| `CLIPVERSE_NVDEC=0` of `CLIPVERSE_CPU_ONLY=1` | Slaat de NVIDIA-decoder over. De CPU-route blijft beschikbaar. |
| `CLIPVERSE_AV1=0` | Gebruikt altijd de meegeleverde FFmpeg. Heeft voorrang op het expliciete pad. |

De opties horen bij het proces. Projectbestanden, bronnamen en HTTP-verzoeken kunnen geen uitvoerbaar bestand of toegestane hash opgeven. Een installatie van Medal is niet vereist. Als er geen passend bestand is, blijft de gewone analyse werken.

## Reikwijdte en terugval

De ingebouwde FFmpeg bepaalt welk echt videospoor is gekozen. De snellere route geldt alleen voor lokale MP4 met één AV1 Main-videospoor op index 0, progressief 8-bit YUV 4:2:0 met tv-bereik en BT.709, vierkante pixels en een klok die bij nul begint. Meerdere audiosporen, een hoesbeeld, ondertitelsporen, gemelde rotatie, HDR of filmgrain sluiten deze route uit. Een venster duurt minimaal één seconde. Bestaande bronrecords zonder actuele codeccontrole worden zo nodig eenmaal met de meegeleverde tool geïnspecteerd. De vaststelling blijft in het proces en verandert geen bronrecords.

De analyse op één beeld per seconde begint altijd op een gehele seconde. Bij de twee gerichte controles kan het begin tussen twee seconden liggen. De eerste controle leest maximaal 60 seconden met vier beelden per seconde voor de gezichten en randen. De tweede leest alleen de benodigde grijsbeelden van 192 × 108 op de oorspronkelijke beeldklok, met maximaal 48 MiB aan pixels. Beide gebruiken hun eigen tijdinstellingen en dezelfde filters als de normale decoder.

De app controleert grootte, regulier bestand, werkelijk pad, SHA-256 en bestandsidentiteit vóór iedere versnelde uitvoering. Na een update die het bestand wijzigt, blijft de ingebouwde tool actief totdat een nieuwe versie afzonderlijk is goedgekeurd. De toegestane hash staat uitsluitend in [media-av1.js](../lib/media-av1.js). De opdracht behoudt de oorspronkelijke CPU-instelling, invoerrestricties, tijdelijke bestanden en voortgang. De helper draait zonder zichtbaar venster met een beperkt omgevingsblok.

Voor de gecombineerde beeldanalyse van 3840 × 2160 bij maximaal 60 fps kan de studio eerst de NVIDIA-decoder proberen. Dit gebeurt alleen voor vensters van 10 tot 600 seconden. De studio verwerkt maximaal één zo’n venster tegelijk via de videokaart. Tijdens een actieve monitor of in de eco- of gamemodus start geen nieuwe hardwareanalyse. De schakelaar voor MiniLM regelt uitsluitend tekstanalyse.

De decoder kiest eerst één beeld per seconde op de videokaart. Alleen de gekozen beelden gaan naar het werkgeheugen voor dezelfde schaal- en kleurconversie als op de CPU. Bij een mislukte start of onvolledige uitvoer wordt het tijdelijke grijsbestand opgeruimd en de lokale FFmpeg opnieuw gecontroleerd voor libdav1d. Na een fout bij de uitvoering van de hardwaredecoder blijft de CPU actief tot de volgende start van de studio. De gemeten tijd voor deze stap zegt niets over de duur van transcriptie en export.

Als libdav1d faalt of de beeldstroom een afwijkend aantal bytes oplevert, probeert de analyse de ingebouwde decoder één keer. De analyse op één beeld per seconde ruimt eerst haar eventuele tijdelijke grijsbestand op. Bij stoppen of een opslagfout volgt geen nieuwe poging. Livebeelden, geluid, scènes op vijf beelden per seconde, browserkopieën, downloads en exports behouden hun eigen decoderpad.

Bij sommige MP4-bestanden meldt de invoerregel alleen het kleurbereik en BT.709. Als de scanmodus daar ontbreekt, controleert Clipverse de progressieve vlag op het gedecodeerde beeld van dezelfde onbewerkte proef. Zowel de toewijzing van invoer 0 naar uitvoer 0 als de exacte pixelindeling moeten overeenkomen. Andere of ontbrekende gegevens leiden tot de standaarddecoder.

## Herkomst en licentie

De beoordeelde Windows x64-uitgave is FFmpeg `n7.1-15-g9fbbd924f2-20241021`, 81.734.496 bytes. De gecontroleerde SHA-256 is `44de507a99559d2b0015682fa6281b4a8412dd43ac5670ebd9b3d9c351e0d978`. De Windows-controle gaf `Valid` voor de Authenticode-handtekening van Medal B.V., certificaatvingerafdruk `1AC35A886D1D5207062B711246292136EB45593E`, met een DigiCert-tijdstempel. Tijdens de lokale proef waren buiten Windows alleen de executable zelf en geen extra codec-DLL's geladen. Dit is een lokale controle van die specifieke uitgave. De runtime voert geen online certificaatcontrole uit. Zie [Get-AuthenticodeSignature van Microsoft](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.security/get-authenticodesignature).

De executable meldt zelf GPL versie 3 of later via `-L`. De bouwopties bevatten `--enable-gpl`, `--enable-version3` en `--enable-libdav1d`. Het algemene bestand `Licenses/ffmpeg_license.txt` bij de aangetroffen installatie vermeldde LGPL 2.1. Voor de beoordeling van deze specifieke executable is de strengere uitkomst van de binary aangehouden. De licentie van FFmpeg hangt af van de gekozen componenten. [FFmpeg over licenties](https://ffmpeg.org/legal.html). GPLv3 §2 staat uitvoering van de ongewijzigde software toe. [GPLv3 bij FFmpeg](https://github.com/FFmpeg/FFmpeg/blob/master/COPYING.GPLv3). De afzonderlijke dav1d-bron gebruikt de tweebepalingen-BSD-licentie. [VideoLAN COPYING](https://github.com/videolan/dav1d/blob/master/COPYING).

Clipverse roept uitsluitend een al aanwezig, ongewijzigd programma aan. Deze wijziging bevat geen externe binary, codecs, installer of licentie voor herdistributie. Bij een eventuele toekomstige bundeling moeten herkomst, toepasselijke licenties en bijbehorende broncode eerst afzonderlijk worden gecontroleerd. De Windows-binaries zijn afkomstig van derde partijen. [FFmpeg-downloadinformatie](https://ffmpeg.org/download.html).

## Controle voor een nieuwe versie

Controleer de ondertekening, herkomst, alle geladen afhankelijkheden, versie, licentie, bouwopties en beschikbare decoders. Herhaal de A/B-test met dezelfde lokale invoer, één CPU-thread en afwisselende volgorde. Vergelijk beeldklokken, oorspronkelijke frames, grijs- en BGR-bytes, gezichts- en bewegingsgegevens en ongewijzigde PCM. Controleer ook een fout halverwege, annulering en een ontbrekende tool. Een andere versie wordt alleen via een gereviewde codewijziging toegelaten. [FFmpeg-documentatie over libdav1d](https://ffmpeg.org/ffmpeg-codecs.html#libdav1d).

De gerichte tests staan in [media-av1.test.js](../test/media-av1.test.js) en [portrait-av1.test.js](../test/portrait-av1.test.js). Kleine integratieproeven gebruiken zelfgegenereerde AV1-video’s. Op Windows met de goedgekeurde binary controleren ze of FFmpeg daadwerkelijk libdav1d meldt. Zonder die binary lopen dezelfde proeven over de oorspronkelijke route.
