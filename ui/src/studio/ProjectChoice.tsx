import { SHARED, type useProjectChoice } from './use-project-choice';

/** The picker for {@link useProjectChoice}. Renders nothing on a server without projects. */
export function ProjectChoice({ choice, label, disabled }: { choice: ReturnType<typeof useProjectChoice>; label: string; disabled?: boolean }) {
  if (!choice.known) return null;
  return (
    <label className="rm-field">
      <span>{label}</span>
      <select value={choice.value} onChange={(e) => choice.setValue(e.target.value)} disabled={disabled}>
        {choice.projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
        <option value={SHARED}>Only what every project shares</option>
      </select>
    </label>
  );
}
