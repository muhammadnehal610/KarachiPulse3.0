import Image from "next/image";
export default function Loading() {
  return (
    <div className="wait" aria-label="Loading dashboard" role="status">
      <Image unoptimized loading="eager" src="/brand/mark.svg" alt="" width={96} height={96} />
      <span />
    </div>
  );
}
