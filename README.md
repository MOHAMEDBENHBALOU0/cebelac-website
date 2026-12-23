# Maison Cebele

Site statique (HTML, CSS, JS) avec réservations enregistrées dans Google Sheets.

## Tester en local

`node dev/server.js`, puis http://localhost:4173. Rien n'est envoyé à Google. Page admin : `/admin.html`, mot de passe `test`.

Les réservations affichées en local sont inventées.

Tests : `node --test dev/backend.test.js dev/stats.test.js`

## Démonstration à montrer au salon

`/?demo` et `/admin.html?demo` : réservations inventées, sans mot de passe. Rien n'arrive dans le Google Sheet, tout reste dans le navigateur du visiteur et recommence chaque jour.

## Mettre à jour le script Google

1. Ouvrir le Google Sheet des réservations, puis Extensions > Apps Script.
2. Remplacer tout le code par celui de `google-apps-script-backend.gs` et enregistrer.
3. Paramètres du projet > Propriétés du script : ajouter `ADMIN_PASSWORD` (un mot de passe long). `NOTIFY_EMAIL` est facultatif : sans lui, les emails vont au compte Google propriétaire.
4. Déployer > Gérer les déploiements > Modifier (crayon) > Nouvelle version.
   - Exécuter en tant que : **Moi**
   - Qui a accès : **Tout le monde**
5. Accepter les autorisations (Sheets et envoi d'emails).
6. Si l'URL a changé, la remplacer dans `config.js`.
7. Vérifier : l'URL ouverte en navigation privée doit afficher `{"success":true}`.

## Utiliser l'administration (`/admin.html`)

- **Accueil** : programme du jour, demandes à confirmer, rappels à envoyer.
- **Agenda** : la journée heure par heure, une colonne par catégorie.
- **Réservations** : recherche, export pour Excel, confirmer, refuser, prévenir sur WhatsApp. Le filtre « Rappels de demain » liste les clientes à rappeler ; le bouton ouvre le message prêt, il reste à l'envoyer.
- **Ajouter** : réservation prise par téléphone, confirmée directement.
- **Clientes** : visites, total estimé et prestation préférée. Une cliente est reconnue par son numéro de téléphone.
- **Statistiques** : rendez-vous confirmés, chiffre d’affaires estimé avec les prix « à partir de », prestations et heures les plus demandées.
- **Réglages** : horaires, fermetures exceptionnelles, prestations (nom, nom en arabe, prix, durée) et nombre de clientes reçues en même temps par catégorie. Tout s'affiche sur le site sans toucher au code. Un rendez-vous déjà pris garde sa place même si sa prestation est supprimée ou renommée.

Chaque cliente reçoit un lien personnel (`rdv.html#code`) pour déplacer ou annuler son rendez-vous. Un rendez-vous déplacé repasse « En attente ».

## Valeurs de départ

Les prestations et horaires de `config.js`, `google-apps-script-backend.gs` et `index.html` ne servent que tant que rien n'a été enregistré dans Réglages. Les cinq catégories, elles, se changent uniquement dans le code.
