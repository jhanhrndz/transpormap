const paths = {
  overview: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  map: 'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2z M9 3v16 M15 5v16',
  alerts: 'M4 4h16v13H9l-5 4z M8 8h8 M8 12h5',
  mine: 'M8 4H5v17h14V4h-3 M8 2h8v5H8z M8 12l2 2 5-5 M8 17h8',
  moderation: 'M12 2l8 4v6c0 4-4 7-8 10-4-3-8-6-8-10V6z M8 12l3 3 5-6',
  profile: 'M8 7a4 4 0 1 0 8 0 4 4 0 0 0-8 0 M4 21v-2a7 7 0 0 1 7-6h2a7 7 0 0 1 7 6v2',
  more: 'M4 12h1 M11.5 12h1 M19 12h1',
} as const;

export function NavigationIcon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}
