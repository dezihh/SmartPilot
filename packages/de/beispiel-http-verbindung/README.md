# Beispiel: HTTP mit Verbindung

Beispiel-Rezept: Zeigt, wie eine Vorlage eine **benannte HTTP-Verbindung**
mitbringt und darüber GET- und POST-Aufrufe macht. Die Verbindung `${cap}_api`
zeigt auf eine öffentliche Demo-API; die Funktionen sind reine Beispiele und
entstehen erst beim Anlegen einer Fähigkeit.

## Was beim Anlegen einer Fähigkeit entsteht

- HTTP-Verbindung `${cap}_api` (Base-URL `https://jsonplaceholder.typicode.com`)
- Funktion `${cap}_posts` — GET `/posts?_limit=3`
- Funktion `${cap}_neuer_post` — POST `/posts` mit `title` und `body`
  (die Demo-API nimmt den Beitrag an und speichert ihn nicht)

## Muster

```jinja
{# GET über die Verbindung #}
{{ http('${cap}_api:/posts?_limit=3') }}

{# POST mit JSON-Body #}
{{ http.request('${cap}_api', '/posts', {
     method: 'POST',
     body: { title: args.title, body: args.body, userId: 1 }
   }) }}
```

Die Verbindung fixiert den Host. Ein Pfad kann die Origin nicht verlassen;
Header und Secrets bleiben in der Verbindung. Für Pakete, die eine eigene
API mit Key ansprechen, wird im Manifest `httpConnections` mit
`headers` und ggf. `allowPrivate` deklariert.

## Nach dem Anlegen der Fähigkeit

1. `${cap}_posts` ausführen.
2. `${cap}_neuer_post` mit Titel und Text ausführen; die Demo-API bestätigt
die Annahme, speichert den Beitrag aber nicht.
3. Die Verbindung im Admin-Bereich unter „HTTP-Verbindungen“ ansehen
   (Header bleiben maskiert).
