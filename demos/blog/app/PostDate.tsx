const format = new Intl.DateTimeFormat("en", {
  dateStyle: "long",
  timeZone: "UTC",
});

export function PostDate({ date }: { date: number }) {
  return (
    <time
      dateTime={new Date(date).toISOString()}
      className="text-sm text-muted-foreground"
    >
      {format.format(date)}
    </time>
  );
}
