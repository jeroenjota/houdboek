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

Het script voert geen databasemigraties uit en maakt geen back-up.
Controleer migraties en maak eerst een herstelbare back-up als de database
voor een nieuwe versie moet worden aangepast.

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
Beperk die apart als andere apparaten er geen toegang toe nodig hebben. Maak
ook een versleutelde back-up en test het terugzetten; dat is nog niet ingericht.
