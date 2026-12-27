# Houdboek op piserver

De productieomgeving gebruikt `192.168.178.10`, MariaDB-database `houdboek`,
Node.js onder `/opt/houdboek/node` en Apache. De API luistert alleen op
`127.0.0.1:3001` en verbindt via de MariaDB-socket
`/run/mysqld/mysqld.sock`. De database-instellingen staan in het
root-only bestand `/etc/houdboek/api.env`.

## Nieuwe versie uitrollen

Voer op de ontwikkelmachine vanuit de projectmap uit:

```sh
bash scripts/deploy-piserver.sh
```

Het script bouwt de huidige lokale broncode, uploadt een nieuwe release naar
`/home/jeroen/apps/houdboek/releases`, installeert de dependencies op de Pi en
start de API opnieuw. Pas na een geslaagde databasecontrole wordt de webversie
onder `/var/www/houdboek/releases` actief gemaakt. Eerdere releases blijven
alleen voor de huidige en de vorige werkende versie bewaard; oudere releases
worden na een geslaagde uitrol verwijderd. Het script voorkomt gelijktijdige
deploys met `/home/jeroen/apps/houdboek/.deploy-lock`. Blijft die map na een
onderbreking staan, controleer dan eerst dat er geen deploy actief is en
verwijder daarna de lege map handmatig.

Voer het script uit in een terminal: sudo op de Pi kan daar om je wachtwoord
vragen. Een grafische omgeving of askpass-programma op de Pi is niet nodig.

Het script voert geen databasemigraties uit en maakt geen back-up.
Controleer migraties en maak eerst een herstelbare back-up als de database
voor een nieuwe versie moet worden aangepast.

Bij het overzetten van development naar productie: stop alle schrijvers,
synchroniseer eerst de database met het onderstaande script en rol daarna
de bijbehorende API en webapp uit. Gebruik de app niet tussen deze stappen.

## Facturen per e-mail

De API verzendt facturen met een PDF-bijlage via SMTP. Configureer lokaal
`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` en
`SMTP_FROM` in `.env`; configureer deze apart in het root-only
`/etc/houdboek/api.env` op de Pi en herstart de API na aanpassing.
De inlognaam en het wachtwoord mogen alleen samen leeg zijn als de SMTP-server
geen authenticatie vereist. `SMTP_SECURE=true` gebruikt TLS vanaf de verbinding;
bij `false` is STARTTLS verplicht. Certificaten worden gecontroleerd.

Standaard accepteert de verzendroute browserverzoeken van
`http://localhost:5173`, `http://127.0.0.1:5173` en
`https://192.168.178.10`. Voor andere webadressen stel je op de API
`MAIL_ALLOWED_ORIGINS` in als een kommagescheiden lijst van volledige origins.
Gebruik geen wildcard. Voor factuur-PDF's en het afdrukvoorbeeld wordt het
meegeleverde, onder de SIL Open Font License beschikbare EB Garamond gebruikt.

Een concept wordt pas openstaand nadat de SMTP-server de e-mail accepteert;
acceptatie garandeert geen aflevering. Bij een onbekende verzenduitkomst:
controleer eerst de ontvanger of mailbox voordat je opnieuw verzendt.
De browser start vóór iedere verzendpoging een download van dezelfde
factuur-PDF die wordt meegestuurd. Sta downloads toe en controleer of het
bestand daadwerkelijk is opgeslagen; de browser kan een download blokkeren
of de gebruiker kan deze annuleren. Als de factuurgegevens tussentijds
veranderen, wordt verzending afgebroken en is een nieuwe download nodig.
Per e-mail kunnen maximaal 100 extra bestanden van samen 25 MB worden
toegevoegd, naast de factuur-PDF. De SMTP-provider kan een lagere limiet
hanteren, mede door de codering van bijlagen. Het mailvenster vermeldt een
kostenoverzicht wanneer extra bestanden zijn toegevoegd, zonder andere eigen
wijzigingen in het bericht te overschrijven.
Het ingestelde bedrijfslogo verschijnt klein onder de e-mailtekst en is een
link naar de ingestelde bedrijfswebsite. Zonder website wordt het logo zonder
link geplaatst; zonder logo blijft de e-mail platte tekst. De website wordt
bij een tekstweergave ook als tekst vermeld. De standaardondertekening gebruikt
de contactpersoon uit de bedrijfsinstellingen, of de bedrijfsnaam als er geen
contactpersoon is ingesteld.
Gereconstrueerde facturen zijn uitsluitend na expliciete bevestiging te
verzenden en de PDF vermeldt dat het niet de originele factuur is.
Interne platformboekingen kunnen niet worden verzonden.
Bij een te late factuur opent het mailvenster een herinnering met het
actuele openstaande bedrag, na eventuele gedeeltelijke afboekingen. Als dat
bedrag vóór verzending verandert, moet de herinnering opnieuw worden geopend.
De PDF wordt opnieuw gemaakt met de kop HERINNERING; eerder meegestuurde extra
bijlagen worden niet bewaard en moeten opnieuw worden geselecteerd.

## Database synchroniseren

**Let op:** de volledige doeldatabase wordt vervangen, inclusief schema en
gegevens. Wijzigingen die alleen op het doel staan gaan verloren. Controleer
vooraf de richting, de migraties en of de appversie met de gekopieerde
database werkt. Synchroniseer nooit terwijl iemand gegevens wijzigt.

Stop de ontwikkel-API en alle andere databaseclients die op development of
productie schrijven. Het script stopt de productie-API tijdelijk en start
die na afloop weer als deze eerst actief was. Het kan andere schrijvers niet
stoppen. Vanuit de projectmap:

```sh
bash scripts/sync-piserver-database.sh naar-productie
# of:
bash scripts/sync-piserver-database.sh naar-development
```

Bevestig de aangegeven richting door de gevraagde tekst letterlijk in te
typen. Voer het script uit in een terminal: sudo op de Pi kan daar om je
wachtwoord vragen, mogelijk meerdere keren. Een grafische omgeving of
askpass-programma op de Pi is niet nodig. Het script gebruikt lokaal `.env`
en op de Pi `/etc/houdboek/api.env`;
eventuele omgevingsvariabelen voor de databaseverbinding worden hierbij niet
gebruikt. Beide databases moeten lokaal op hun eigen machine draaien.
Development gebruikt de draaiende Docker-container `mariadb`; diens poort
3306 moet op de in `.env` ingestelde lokale `DB_HOST` en `DB_PORT` zijn
gepubliceerd. `DB_SOCKET` wordt voor development niet ondersteund. Gebruik
voor een anders genoemde container bijvoorbeeld:

```sh
HOUDBOEK_DB_CONTAINER=mijn-mariadb bash scripts/sync-piserver-database.sh naar-productie
```

Docker moet via een lokale Unix-socket bereikbaar zijn. In de container en op
de Pi zijn `mariadb` en `mariadb-dump` nodig; op beide machines ook Node.js en
de geïnstalleerde app-dependencies. De databasegebruikers hebben rechten nodig
voor een volledige dump en voor het verwijderen en aanmaken van hun database,
tabellen en eventuele routines, triggers en events. De synchronisatie voert
geen migraties uit.

Voor het overschrijven maakt het script een SQL-back-up **van het doel** en
bewaart daar de drie nieuwste door dit script gemaakte back-ups:

- Development: `~/.local/share/houdboek/db-backups/`
- Productie: `/var/lib/houdboek/db-backups/` (root)

De back-ups en tijdelijke export zijn **niet versleuteld**; de bestanden zijn
alleen toegankelijk voor hun eigenaar. De overdracht loopt via SSH. Zorg zelf
voor versleutelde externe back-ups en test het terugzetten regelmatig: lokale
back-ups beschermen niet tegen verlies van de machine. Tijdens een overdracht
staat tijdelijk een volledige export op beide machines.

### Back-up terugzetten

Stop eerst alle schrijvers. Een herstelactie vervangt de volledige database.
Kies een exact back-upbestand; het onderstaande voorbeeld moet worden
aangepast. Lokaal, vanuit de projectmap:

```sh
bash scripts/database-sync-helper.sh restore development "$PWD" \
  < "$HOME/.local/share/houdboek/db-backups/BACKUPNAAM.sql"
```

Geef hierbij zo nodig ook `HOUDBOEK_DB_CONTAINER` op.

Voor productie: bekijk de back-ups met
`ssh -t jeroen@192.168.178.10 'sudo ls -l /var/lib/houdboek/db-backups'`.
Zet de helper op de Pi, stop de API en herstel het gekozen bestand:

```sh
ssh jeroen@192.168.178.10 'umask 077; cat > "$HOME/apps/houdboek/restore-helper.sh"' \
  < scripts/database-sync-helper.sh
ssh -t jeroen@192.168.178.10 'sudo systemctl stop houdboek-api'
ssh -t jeroen@192.168.178.10 "sudo bash -c 'exec bash /home/jeroen/apps/houdboek/restore-helper.sh restore production /home/jeroen/apps/houdboek < /var/lib/houdboek/db-backups/BACKUPNAAM.sql'"
ssh jeroen@192.168.178.10 'rm "$HOME/apps/houdboek/restore-helper.sh"'
```

Controleer na herstel de database en appversie, start daarna de productie-API
met `ssh -t jeroen@192.168.178.10 'sudo systemctl start houdboek-api'` en
controleer de app. Bij een mislukte productie-import blijven de API en de
deployvergrendeling uit voorzorg gestopt respectievelijk staan. Verwijder
pas na geslaagd herstel en controle de lege vergrendeling met
`ssh jeroen@192.168.178.10 'rmdir "$HOME/apps/houdboek/.deploy-lock"'`.
Bij een mislukte development-import moet ook daar eerst de back-up worden
hersteld voordat de ontwikkel-API weer start.

### Boekjaren

Migratie `028_boekjaren.sql` volgt op migratie 027. Maak eerst een versleutelde
back-up en controleer dat deze kan worden teruggezet; de migratie bevat
schemawijzigingen die niet automatisch worden teruggedraaid. Test de migratie
en MariaDB-compatibiliteit eerst buiten productie. Het deployscript voert de
migratie niet uit.

Migratie `029_boekjaar_beginstanden.sql` volgt op migratie 028. Maak opnieuw
een back-up. De bestaande beginstanden worden aan het actieve boekjaar
gekoppeld; daarna worden beginstanden afzonderlijk per boekjaar opgeslagen.

Het actieve kalenderjaar geldt voor alle apparaten en wordt bij Instellingen
gekozen. Jaarafsluiting en het overzetten van beginstanden naar een nieuw
boekjaar gebruiken de beginstanden van dat jaar. Voor een nieuw of historisch
boekjaar kun je de beginstanden per rekening invoeren en in Grootboek controleren
en activeren. De openingsbalans moet in evenwicht zijn; W&V-rekeningen hebben
geen beginstand en debiteuren/crediteuren moeten per externe aansluiten.
Bij de jaarafsluitingsproefberekening kun je de voorgestelde eindstanden
overnemen als beginstanden van het volgende boekjaar. Dit vervangt eventuele
beginstanden van dat volgende jaar na bevestiging. Openstaande facturen uit
oudere jaren kunnen nog met een boeking uit het actieve jaar worden betaald.

Instellingen bevat een proefberekening van het jaarresultaat en de voorgestelde
beginbalans, inclusief relatiesaldi. Die controleert onder meer of de
beginbalans, journaalposten en externe beginstanden aansluiten. De berekening
is een momentopname en wijzigt of sluit niets af.

## Toegang

Open `https://192.168.178.10/`. Apache accepteert alleen clients uit
`192.168.178.0/24` en vraagt om gebruikersnaam `jeroen` en een wachtwoord.
Het wachtwoord kun je op je eigen computer ophalen met:

```sh
ssh jeroen@192.168.178.10 'cat ~/.config/houdboek/website-password'
```

Deel het wachtwoord niet. De verbinding gebruikt een lokale
certificaatautoriteit. Kopieer **alleen het publieke certificaat**:

```sh
scp jeroen@192.168.178.10:/etc/houdboek/local-ca.crt ~/houdboek-local-ca.crt
```

Controleer vóór het vertrouwen de SHA-256-vingerafdruk:

```text
19:2F:C0:BB:C6:27:81:CC:BD:2A:2E:FD:F8:75:80:89:D5:09:28:70:2C:E0:24:EA:CB:CB:B5:76:96:67:32:D4
```

Installeer het certificaat als vertrouwde certificaatautoriteit op ieder
apparaat dat de app gebruikt; de werkwijze verschilt per besturingssysteem
en browser. Vertrouw het uitsluitend als de vingerafdruk klopt. De privésleutel
van de CA blijft op de Pi in `/etc/houdboek/tls/ca.key` en moet geheim blijven.
Het servercertificaat is 397 dagen geldig en moet vóór afloop worden vernieuwd.

De bestaande MariaDB-listener op `192.168.178.10:3306` is niet aangepast.
Beperk die apart als andere apparaten er geen toegang toe nodig hebben. Een
versleutelde externe back-up is nog niet ingericht.
