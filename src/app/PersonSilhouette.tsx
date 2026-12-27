// Neutral fallback for accounts without a profile photo.
export default function PersonSilhouette() {
  return (
    <svg className="person-silhouette" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="7.5" r="4" />
      <path d="M3.5 21v-1.5a8.5 8.5 0 0 1 17 0V21z" />
    </svg>
  );
}
