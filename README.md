# Maison Cebele

Site statique (HTML, CSS, JS) avec réservations enregistrées dans Google Sheets.

## Tester en local

`node dev/server.js`, puis http://localhost:4173. Rien n'est envoyé à Google. Page admin : `/admin.html`, mot de passe `test`.

Tests : `node --test dev/backend.test.js`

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

## Modifier les prix, durées ou horaires

Les changer dans `config.js`, `google-apps-script-backend.gs` et `index.html`, puis lancer les tests et redéployer le script. `CAPACITY`, dans le script, fixe le nombre de clientes reçues en même temps par catégorie.
