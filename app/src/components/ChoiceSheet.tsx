import { RadioRow, Sheet } from './Sheet';

/** Pick one of a few options; a pick closes the sheet (Task 18, D18). */
export function ChoiceSheet<T extends string>({
  visible,
  title,
  options,
  value,
  onSelect,
  onClose,
}: {
  visible: boolean;
  title: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onSelect(value: T): void;
  onClose(): void;
}) {
  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      {options.map((o) => (
        <RadioRow
          key={o.value}
          label={o.label}
          selected={o.value === value}
          onPress={() => {
            onSelect(o.value);
            onClose();
          }}
        />
      ))}
    </Sheet>
  );
}
