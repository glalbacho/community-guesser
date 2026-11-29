# Multiplayer implementation plan

## Meme Battle
- Lobby setting: different frames per player by default; same frames optional. Apply to both single frames and four-panel comics. Sample without replacement across players where possible.
- Keep frame assignments server-side and expose only the player's own frames during creation. Frame endpoint must authorize access by player and phase; no episode metadata in public payload.
- Attach each author's frame tokens to their submitted entry. Render each entry using its own images.
- Shuffle entries once on server. Present one entry at a time to all clients, with a server-controlled 15-second voting window per entry. Accept ratings only for the current entry; no self-voting. Preserve existing Like/Neutral/Dislike scoring.
- After sequential ratings, allow one optional favorite selection per player per round, excluding their own entry. Favorite votes do not affect regular scores. Keep round winners and favorite counts across rounds; show the most-favorited memes at game end, including ties.
- Reset all match-specific state on restart. Test two and multiple players, timeouts, disconnects, unauthorized frames, duplicate votes and four-panel entries.

## Drawing games
- Reusable canvas editor: pointer events for mouse/touch, colors, brush size, eraser, undo, clear, timed autosave/submission. Bound image size and validate payloads; store temporary drawings separately from lobby state.
- Copy the Frame: pass the preceding drawing to the next player; optional decreasing time.
- Telephone: alternate descriptions and drawings, then reveal full chains.
- Draw & Guess: lobby setting Drawing Rounds (default 3, proposed range 1–10), independent of player count; drawing time default 60 seconds. Rotate players cyclically, including when rounds exceed player count. Original frame -> N drawings -> episode guess. Keep original episode secret until guessing ends. Consider parallel chains so everyone participates each phase; ensure guesser has not seen the original when feasible.
- Server controls phase deadlines and chain assignment. Only expose the current task; reveal full chain after completion. Reuse existing lobby and frame-delivery infrastructure.
- This document is a specification only; no runtime behavior is changed by it.
