const TONES = {
  account: "bg-signal text-ink",
  app: "bg-ink text-paper border-rule border",
};

// The first letter of a name, as the picture of an account or an app.
export function Avatar({
  name,
  tone,
  large = false,
}: {
  name: string;
  tone: keyof typeof TONES;
  large?: boolean;
}) {
  return (
    <span
      className={`${TONES[tone]} grid shrink-0 place-items-center font-black uppercase ${large ? "size-14 text-3xl" : "size-9 text-lg"}`}
      aria-hidden="true"
    >
      {name.slice(0, 1)}
    </span>
  );
}
