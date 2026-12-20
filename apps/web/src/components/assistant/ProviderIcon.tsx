import { MARKS, providerMarkKey, providerSlug, type Mark } from "./providerMarks";

function MarkSvg({ mark }: { mark: Mark }) {
  return (
    <svg viewBox={mark.viewBox} width="14" height="14" aria-hidden>
      {mark.shapes.map((shape, i) => {
        const fill = shape.fill ?? "currentColor";
        if (shape.rect) {
          const [x, y, w, h] = shape.rect;
          return <rect key={i} x={x} y={y} width={w} height={h} fill={fill} />;
        }
        if (shape.points) return <polygon key={i} points={shape.points} fill={fill} />;
        return <path key={i} d={shape.d} fill={fill} clipRule={shape.clipRule} />;
      })}
    </svg>
  );
}

/** Small provider mark for a model row. Unknown providers get a letter tile. */
export function ProviderIcon({ id }: { id: string }) {
  const key = providerMarkKey(id);
  const mark = key ? MARKS[key] : undefined;
  const letter = (providerSlug(id)[0] ?? "?").toUpperCase();
  return (
    <span
      aria-hidden
      className="inline-flex h-4 w-4 shrink-0 items-center justify-center overflow-hidden rounded-[4px]"
      style={{
        background: mark?.bg ?? "#ececec",
        color: mark?.fg ?? "#404040",
        boxShadow: mark?.border ? "inset 0 0 0 1px #e4e4e4" : undefined
      }}
    >
      {mark ? <MarkSvg mark={mark} /> : <span className="text-[9px] font-semibold leading-none">{letter}</span>}
    </span>
  );
}
