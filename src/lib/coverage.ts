/**
 * The sectors MMS PLUS Newspapers covers. Each one is a story tag, so a writer who
 * tags a story "energy" files it under Energy, and /?tag=energy lists the sector.
 * Tags are lowercase slugs, matching what the editor's tag field produces.
 */
export const COVERAGE_AREAS: ReadonlyArray<{ label: string; tag: string }> = [
  { label: 'Finance & Economy', tag: 'finance-economy' },
  { label: 'Energy', tag: 'energy' },
  { label: 'Maritime', tag: 'maritime' },
  { label: 'Transport & Logistics', tag: 'transport-logistics' },
  { label: 'Infrastructure', tag: 'infrastructure' },
  { label: 'Aviation & Aeronautics', tag: 'aviation-aeronautics' },
  { label: 'Insurance & Risk Management', tag: 'insurance-risk-management' },
  { label: 'Global & Africa', tag: 'global-africa' },
  { label: 'Sustainability & Branding', tag: 'sustainability-branding' },
  { label: 'Education', tag: 'education' },
  { label: 'Politics & Policy', tag: 'politics-policy' },
  { label: 'Industry & Markets', tag: 'industry-markets' },
  { label: 'Real Estate', tag: 'real-estate' },
  { label: 'Sports', tag: 'sports' },
  { label: 'Interview', tag: 'interview' },
  { label: 'My Story', tag: 'my-story' },
];

/** The sector name for a tag, or null when the tag is not one of the coverage areas. */
export function coverageLabel(tag: string): string | null {
  return COVERAGE_AREAS.find((a) => a.tag === tag.toLowerCase())?.label ?? null;
}
