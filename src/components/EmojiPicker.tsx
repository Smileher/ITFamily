import { Button } from "@fluentui/react-components";
import officialEmojis from "../emoji.json";
import CachedImage from "./CachedImage";

export default function EmojiPicker({ disabled, onSelect }: {
  disabled: boolean;
  onSelect: (token: string) => void;
}) {
  return <div className="emoji-picker" role="group" aria-label="官方表情">
    {Object.entries(officialEmojis).map(([name, slug]) => <Button key={name} size="small" appearance="subtle"
      title={name} aria-label={name} disabled={disabled} onClick={() => onSelect(`[${name}]`)}>
      <CachedImage className="official-emoji" src={`https://img.ithome.com/app/emotion/imgs/rm_e_${slug}.png`} alt={name} />
    </Button>)}
  </div>;
}
