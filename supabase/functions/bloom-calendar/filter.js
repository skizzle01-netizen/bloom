// Decides which FamilyWall events may show in Bloom.
// `hers` comes from her own FamilyWall link, so it only holds what her account can see.
// `tagsElsewhere` (uid -> names) comes from the parent's link and is used only to complete tags,
// because a FamilyWall link leaves its own owner out of the tag list. It never adds an event.
export function visible(hers, tagsElsewhere, member) {
  const me = member.trim().toLowerCase();
  return hers.filter((e) => {
    const tags = [...(e.tags || []), ...(tagsElsewhere.get(e.uid) || [])].map((t) => t.toLowerCase().trim());
    return !tags.length || tags.some((t) => t === me || t.split(/\s+/)[0] === me);
  }).map(({ tags: _t, uid: _u, ...e }) => e);
}
