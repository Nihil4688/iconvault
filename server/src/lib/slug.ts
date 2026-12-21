// Turns file names into display names and URL/CSS-friendly slugs.

const MAX_LENGTH = 100;

// "Arrow Left.svg" -> "Arrow Left". Falls back to "Icon" for an empty result.
export function nameFromFileName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const name = base.replace(/\.svg$/i, "").replace(/\s+/g, " ").trim().slice(0, MAX_LENGTH).trim();
  return name || "Icon";
}

export function duplicateDisplayName(baseName: string, duplicateNumber: number): string {
  const suffix = `-${duplicateNumber}`;
  return `${baseName.slice(0, MAX_LENGTH - suffix.length).trimEnd()}${suffix}`;
}

export function normalizeLegacyDuplicateName(name: string, slug: string): string {
  const match = name.match(/^(.*?) \((\d+)\)$/);
  if (!match) return name;
  const [, baseName, duplicateNumber] = match;
  if (!baseName || !duplicateNumber) return name;
  if (slug.toLowerCase() !== `${slugify(baseName)}-${duplicateNumber}`.toLowerCase()) return name;
  return duplicateDisplayName(baseName, Number(duplicateNumber));
}

// "Arrow Left!" -> "arrow-left". Letters with accents lose the accent. Falls back to "icon".
export function slugify(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "")
    .slice(0, MAX_LENGTH)
    .replace(/[-_]+$/g, "");
  return slug || "icon";
}
