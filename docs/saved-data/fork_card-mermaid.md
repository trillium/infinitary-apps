# The switch for Mermaid graphs in cards

"Mermaid graphs in cards" is one row of the settings table, `card-mermaid`, absent until someone turns it off or on (`src/core/storage/fork_cardMermaid.ts`).
A build before it never reads the row.
A card keeps the drawing, as inline SVG in its body, so an older build shows a card drawn by a newer one.
Neither is a migration, and the format revision stays as it is.
