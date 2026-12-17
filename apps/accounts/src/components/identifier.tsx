import { LongId } from "./long-id";

export function Identifier({ term, value }: { term: string; value: string }) {
  return (
    <div className="grid min-w-0 gap-1">
      <dt className="text-muted font-mono text-[0.7rem] tracking-widest uppercase">{term}</dt>
      <dd className="min-w-0">
        <LongId value={value} label={term} />
      </dd>
    </div>
  );
}
