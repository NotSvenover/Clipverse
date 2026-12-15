# Ondertitels en openingshooks in CLIPVERSE

## Richtlijnen en keuzes

- TikTok adviseert 9:16, een vroege hook en tekst en ondertitels binnen de zichtbare zone. De voorbeelden openen onder meer met een vraag, een concrete bewering of een zichtbare onthulling. TikTok laat in de In-Feed-specificaties zien dat ruimte voor bediening varieert met beschrijvingslengte en interactieve elementen. [TikTok Creative Codes](https://ads.tiktok.com/business/en/creative-codes) · [TikTok In-Feed-specificaties](https://ads.tiktok.com/resources/help/article/tiktok-reservation-in-feed-ads-reach-frequency)
- YouTube Shorts toont in de eigen editor richtlijnen voor tekst bij schermranden en plekken waar bediening verschijnt. Gebruik compacte tekst in het zichtbare beeld en geef een openingsregel een eigen positie en duur. [YouTube Help over visuele hulplijnen en teksttiming](https://support.google.com/youtube/answer/16215842?hl=en)
- De TikTok-bronnen behandelen advertenties. Beide platforms kunnen overlays per toestel of weergave wijzigen. De bestaande platformmarges in CLIPVERSE zijn redactionele marges. Ze zijn geen officiële afmetingen voor organische video en garanderen geen vrije ruimte voor elke appweergave.

## Werking

Kies in de editor **Volledig beeld + openingshook**. Het uitvoerformaat springt naar 9:16. De bron past volledig, met behoud van beeldverhouding, in het middelste deel van het canvas. Een bewegende donkere blur vult de rest. De openingshook staat maximaal 2,6 seconden in de bovenste strook, wit met schaduw en maximaal twee regels. Vul desgewenst losse accentwoorden in, gescheiden door komma's. Schakel **Openingshook tonen** uit voor dezelfde compositie zonder titel of kies **Volledig beeld** voor een schone compositie. De editor toont een directe canvasweergave. **Rendercontrole** en export gebruiken dezelfde FFmpeg- en ASS-route en dezelfde cliprevisie. De directe weergave benadert FFmpeg-blur, fontmetriek en animaties.

Bij **Automatische ondertitels vernieuwen** wordt de audio uit de opgeslagen bronintervallen opnieuw gelezen. Automatisch detecteert de taal per audiovenster. Nederlands en Engels zijn ook handmatig afdwingbaar. Alleen het expliciete selectievakje vertaalt naar Engels. Het vernieuwen behoudt in deze editor gemarkeerde handmatige regels en is beschikbaar via de bestaande ongedaanmaakfunctie. Regels bewerken en timen gebeurt in bronseconden. Oudere captions zonder handmatige markering worden als automatische regels behandeld.

Het lokale meertalige Whisper Tiny-model krijgt vensters van maximaal 24 seconden, met waar mogelijk een snede in een pauze. De controles signaleren ongeldige en overlappende tijdcodes, onwaarschijnlijk lange of snelle passages, herhaalde tekst en tekst op bijna stille audio. Bij een lage heuristische kwaliteitsscore volgt maximaal één lokale herkansing per venster met beam search. De score is geen gekalibreerde modelconfidence. Een zeer constante toon kan worden overgeslagen, maar muziek, zang, ruis en overlappende sprekers vragen nog menselijke review. Woordtijdcodes kunnen worden geschat wanneer het geïnstalleerde model alleen segmenttijdcodes levert. Taalwisselingen binnen één venster blijven lastig en woorden kunnen worden afgesneden als er geen stilte nabij een vensterrand ligt.

Vernieuwing en de montagefunctie lezen vers uit de bron. Publicatiesuggesties gebruiken voor clips zonder captions alleen transcriptgegevens uit de eigen analysejob, indien beschikbaar. De bestaande geëxporteerde bestanden en opgeslagen clipteksten blijven bewaard. Lokale transcriptie vereist het vooraf geïnstalleerde Whisper-model.

## Verificatie

- De tester heeft de drie genoemde platformbronnen opnieuw gecontroleerd. De YouTube-hulplijnen houden rekening met bediening en verschillen tussen toestellen. De TikTok-specificaties geven aparte sjablonen voor verschillende advertentievarianten.
- Een nieuwe regressiefixture reproduceert verzonnen tekst tijdens stilte met één korte klik. Langere cues vereisen nu hoorbaar signaal in meerdere audioframes van 20 ms. Dit is een energiecontrole. Aanhoudende muziek kan die controle nog steeds passeren.
- De regressiefixtures controleren stilte, een constante toon, ongeldige tijdcodes, snelle woorden en Nederlands/Engels via gecontroleerde decoderuitvoer.
- De lokale Whisper Tiny-smoketest op gemoduleerde synthetische audio activeerde de herkansing. De korte verzonnen tekst uit de eerste proef werd na aanscherping van de controle op spaarzame segmenten weggelaten.
- Een echte FFmpeg-render controleert de bronranden, bewegende blur, bovenste titelstrook, leesbare ondertitels en uitgeschakelde hook. De geïsoleerde API-test vergelijkt framehashes van controlepreview en export, controleert de revisie en bevestigt dat een oud brontranscript niet in een nieuw stil fragment belandt.
- Uitspraaknauwkeurigheid op echte Nederlandse en Engelse opnames, timingscores ten opzichte van handmatig gelabelde spraak en de actuele platformbediening op fysieke toestellen zijn niet gemeten.
