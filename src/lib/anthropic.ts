/**
 * Společné hlavičky pro volání Anthropic API (12. 9. 2026).
 *
 * PROČ TO TU JE: klíč v portálu je vydaný pro celou organizaci, ne pro jeden
 * pracovní prostor. Takový klíč API odmítne s hláškou
 *
 *   „This API key is not scoped to a workspace, so this request must include
 *    the anthropic-workspace-id header…"
 *
 * a protože se odpověď nikde neukazovala, vypadalo to, že Bruno prostě mlčí
 * (12. 9. 2026: „Bruno nekomunikuje"). Totéž potichu shazovalo i čtení
 * dokladů z fotky.
 *
 * ANTHROPIC_WORKSPACE_ID — ID pracovního prostoru z konzole Anthropicu.
 * Když je vyplněné, přiloží se; když ne, hlavička se nepošle a klíč vázaný
 * na jeden prostor funguje jako dřív.
 */
export function anthropicHlavicky(klic: string): Record<string, string> {
  const prostor = process.env.ANTHROPIC_WORKSPACE_ID?.trim();
  return {
    'content-type': 'application/json',
    'x-api-key': klic,
    'anthropic-version': '2023-06-01',
    ...(prostor ? { 'anthropic-workspace-id': prostor } : {}),
  };
}

/**
 * MODEL, KTERÝM PORTÁL MLUVÍ (oprava 7. 12. 2026).
 *
 * PROČ NA JEDNOM MÍSTĚ: název modelu byl napsaný v sedmi souborech zvlášť
 * (Bruno, jeho odpovědi, tracklist, „o čem je kniha", EMA, účtenky, popisky
 * na sítě, chat nad Wikipedií). Když Anthropic 30. 11. 2026 vyřadil
 * `claude-sonnet-4-5`, přestalo fungovat všech sedm naráz — a protože každá
 * z těch věcí mlčí „slušně", nikomu to nepřišlo jako porucha. Bruno od té
 * doby na každou zprávu dostal 404 a vypadalo to, že se nemá k čemu vyjádřit.
 *
 * Napříště se mění jedno slovo tady. Každé volání si dál smí vzít svůj
 * vlastní model proměnnou prostředí (BRUNO_MODEL, EMA_MODEL, UCTENKA_MODEL,
 * WIKI_CHAT_MODEL) — tohle je jen to, co platí, když se nic nenastaví.
 */
export const MODEL_VYCHOZI = 'claude-sonnet-5-5';
