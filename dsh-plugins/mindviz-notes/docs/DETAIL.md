# MindViz Notes

Dieses Plug-in verbindet DeepSeek Harness mit deiner MindViz-Notes-App. Die Anmeldung läuft über den OAuth-2.1-Server deines Supabase-Projekts (Authorization Code mit PKCE). Alle Datenzugriffe gehen mit deinem OAuth-Zugriffstoken an PostgREST, sodass ausschliesslich die Row-Level-Security-Regeln deines Projekts entscheiden, welche Daten der Agent liest oder schreibt.

## Funktionen

### Lesende Werkzeuge

| Werkzeug | Zweck |
|---|---|
| `mindviz_status` | Verbindungsstatus, angemeldetes Konto, Token-Gültigkeit |
| `mindviz_configure` | Client-ID und Client-Secret aus Supabase hinterlegen |
| `mindviz_connect` | Browser-Anmeldung starten und Callback empfangen |
| `mindviz_disconnect` | Gespeicherte Anmeldung entfernen |
| `mindviz_search_notes` | Notizen nach Titel und Inhalt durchsuchen |
| `mindviz_get_note` | Eine Notiz lesen (Rich Text als Klartext, optional roh) |
| `mindviz_list_notes` | Notizen auflisten, nach Ordner und Typ filterbar |
| `mindviz_list_folders` | Ordnerbaum als Liste |
| `mindviz_list_tasks` | Aufgaben mit Status, Priorität und Fälligkeit |
| `mindviz_list_events` | Kalendereinträge in einem Zeitfenster |
| `mindviz_list_decks` | Lernsets inklusive Kartenanzahl |
| `mindviz_list_cards` | Lernkarten, optional nur fällige Karten |

### Schreibende Werkzeuge

| Werkzeug | Zweck |
|---|---|
| `mindviz_create_note` | Rich-Text-Notiz anlegen (optional in Ordner/Projekt) |
| `mindviz_update_note` | Titel/Inhalt ändern, mit `expected_updated_at`-Konfliktschutz |
| `mindviz_create_task` | Aufgabe anlegen |
| `mindviz_update_task` | Aufgabe ändern oder erledigen/wieder öffnen |
| `mindviz_create_event` | Kalendereintrag anlegen |
| `mindviz_update_event` | Kalendereintrag ändern |
| `mindviz_cancel_event` | Termin als abgesagt markieren statt löschen |
| `mindviz_create_deck` | Lernset anlegen |
| `mindviz_create_card` | Lernkarte anlegen |
| `mindviz_update_card` | Lernkarte ändern |

Es gibt bewusst **keine Löschwerkzeuge**: Notizen und Aufgaben werden in der App hart gelöscht, es gibt keinen Papierkorb. Termine werden stattdessen als abgesagt markiert.

### Konfliktschutz

`mindviz_update_note`, `mindviz_update_task`, `mindviz_update_event` und `mindviz_cancel_event` verlangen den zuletzt gelesenen `updated_at`-Wert. Der Schreibvorgang trifft dann nur die Zeile, die noch diesen Stand hat. Wurde sie inzwischen geändert, liefert das Werkzeug einen Konflikt mit dem aktuellen `updated_at`, statt die neuere Version zu überschreiben. Lernkarten besitzen keine Versionsspalte; dort gewinnt die letzte Änderung.

## Einrichtung

1. Im Supabase-Dashboard unter **Authentication → OAuth Server** den OAuth-2.1-Server aktivieren und den **Authorization Path** auf `/oauth/consent` setzen. Die App liefert diese Seite unter `app/oauth/consent` bereits mit.
2. Unter **Authentication → OAuth Apps** eine neue Anwendung anlegen:
   - Client-Typ: **Confidential**
   - Redirect-URI: exakt `http://127.0.0.1:47823/oauth/callback`
3. Im Chat `mindviz_configure` mit Client-ID und Client-Secret aufrufen.
4. `mindviz_connect` aufrufen, im Browser anmelden und die Freigabe bestätigen.
5. Mit `mindviz_status` prüfen, ob das Konto verbunden ist.

Die Callback-URI muss exakt mit der registrierten URI übereinstimmen. Wird der Port über die Umgebungsvariable `MINDVIZ_NOTES_REDIRECT_PORT` geändert, muss die neue URI im Dashboard registriert werden.

## Sicherheit

- Der Callback-Listener bindet ausschliesslich an `127.0.0.1` und akzeptiert nur den Pfad `/oauth/callback`.
- Jede Anmeldung verwendet einen frischen PKCE-Verifier und einen zufälligen `state`-Wert; fremde oder abgelaufene Callbacks werden abgelehnt.
- Client-Secret, Zugriffstoken und Refresh-Token liegen im Credential-Speicher von DSH, nicht in der Plugin-Konfiguration. `mindviz_status` und die Werkzeuge geben keine Secrets aus.
- Der Zugriffstoken wird bei Bedarf über den Refresh-Token erneuert. Ein widerrufener Grant wird erkannt und aus dem Speicher entfernt.

## Scopes

Das Plug-in fordert `email profile offline_access` an und bewusst **kein** `openid`. Supabase erzeugt nur für `openid` ein ID-Token; Projekte, die JWTs noch mit dem symmetrischen HS256-Schlüssel signieren, scheitern an diesem Schritt nach dem Code-Austausch. Für den Datenzugriff über PostgREST ist kein ID-Token nötig. Wer später asymmetrische Signaturschlüssel aktiviert, kann `openid` über die Umgebungsvariable `MINDVIZ_NOTES_SCOPE` ergänzen.

## Grenzen

- Schreibzugriffe beschränken sich auf Anlegen, Ändern, Erledigen und Archivieren; Löschen ist nicht implementiert.
- Notizen werden als HTML geschrieben. Die App zeigt Inhalte in ihrem Editor; ein gleichzeitig geöffneter Editor kann bei einer Agenten-Änderung einen Konflikt anzeigen, weil die App ihre eigene Versionsprüfung verwendet.
- Der Agent sieht nur Daten, die die RLS-Regeln für das angemeldete Konto freigeben (Lesen wie Schreiben).
- Die einmalige Browser-Anmeldung kann nicht automatisiert werden; sie erfordert die Eingabe der Zugangsdaten durch dich.
- Sehr lange Notizen werden für die Modellantwort gekürzt; der vollständige Inhalt bleibt in der App.
