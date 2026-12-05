# claude-code-mods

Otto mod per Claude Code. `switchboard` è il pannello 🧩 che le accende e le spegne: installalo per primo, le altre ne dipendono.

| Mod | Cosa fa |
| --- | --- |
| `brain-dump` | /brain <testo dettato>: fa 2-3 domande e riscrive il prompt con la struttura consigliata da Anthropic |
| `chat-inventory` | Pannello Inventario: attività da fare e fatte della sessione, come in Cowork (/inventario) |
| `effort-optimizer` | Legge ogni prompt e sceglie da sola l'effort giusto (low, medium, high, xhigh) |
| `good-night` | /goodnight 2M 07:30: limite di token per i lavori notturni; a limite raggiunto ferma Claude fino al mattino |
| `reflect` | Regole tue, globali o per progetto, che Claude rilegge a ogni messaggio (/regola, /regole) |
| `screen-share` | /screenshare on: oscura sullo schermo email, telefoni, IBAN, codici fiscali, carte, chiavi e password |
| `switchboard` | Pannello con tutte le mod: accendile e spegnile con un clic (/mods) |
| `where-am-i` | Riga fissa sopra il prompt: obiettivo, cosa è fatto, cosa sta succedendo e il prossimo passo (/dove) |

## Installazione

Al prompt di una sessione di Claude Code nel terminale:

```
/plugin install switchboard --marketplace alfo93/claude-code-mods
```

Rispondi `y` per aggiungere il marketplace, poi scegli dove installarla (Invio per l'utente). Ripeti con il nome di ogni altra mod, per esempio:

```
/plugin install where-am-i --marketplace alfo93/claude-code-mods
```

Da una shell: `claude plugin install <mod> --marketplace alfo93/claude-code-mods`.

Nell'app desktop: + accanto alla casella del prompt, Plugins, Add marketplace con `alfo93/claude-code-mods`, poi Add plugin.

Il pannello 🧩 si clicca nel layout a schermo intero del terminale; altrimenti `ctrl+x tab`, poi `m`, oppure `/mods`.
