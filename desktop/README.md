# Clipverse Studio voor Windows x64

Voer desktop/install.ps1 uit in PowerShell met de .NET 10 SDK, WebView2 Runtime en Node 24 in Program Files. Installeer de bestaande Clipverse-afhankelijkheden eerst. De app gebruikt de projectmap op zijn huidige locatie. Voer het script opnieuw uit na verplaatsen van de map. Sluit het appvenster voor een nieuwe desktopbuild.

De app controleert de installatie-id van de lokale launcher op 127.0.0.1:3212. De bestaande service blijft na sluiten beschikbaar voor taken en de oude browser. Start geen tweede kopie van de database. De bestaande updateknop herlaadt de studio, nieuwe desktopcode vereist opnieuw bouwen.

Sla open montages op. Gebruik in de oorspronkelijke browser Instellingen → Overdracht → Browsergegevens exporteren. Open alleen je eigen bestand onder Instellingen → Overdracht in de app en heropen de app. Bestaande sleutels krijgen voorrang. Herhaal voor andere browserprofielen indien nodig. Cookies, tabbladen, niet-opgeslagen invoervelden en logins van externe websites worden niet gekopieerd. Bewaar het overdrachtsbestand privé.

Open **Clipverse Studio** via het bureaublad of Start. Opnieuw openen haalt hetzelfde venster terug. Het kruisje verbergt het venster in het systeemvak. Dubbelklik op het pictogram om terug te keren. Beweeg de muis erover voor de livegroep en klik rechts voor Live volgen of App afsluiten. De lokale service blijft bij afsluiten actief voor lopende taken. Met de optie `--tray` start Studio direct in het systeemvak.
