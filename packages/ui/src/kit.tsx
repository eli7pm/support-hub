import { type ComponentProps, type ComponentType, createContext, type ReactNode, useContext, useId } from "react";
import { ChevronRightIcon } from "lucide-react";
import { Alert, AlertDescription } from "./components/ui/alert.tsx";
import { Badge as ShadcnBadge } from "./components/ui/badge.tsx";
import { Button as ShadcnButton } from "./components/ui/button.tsx";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "./components/ui/card.tsx";
import { Checkbox as ShadcnCheckbox } from "./components/ui/checkbox.tsx";
import { Collapsible as ShadcnCollapsible, CollapsibleContent, CollapsibleTrigger } from "./components/ui/collapsible.tsx";
import { Input as ShadcnInput } from "./components/ui/input.tsx";
import { Label } from "./components/ui/label.tsx";
import { NativeSelect, NativeSelectOption } from "./components/ui/native-select.tsx";
import { Textarea as ShadcnTextarea } from "./components/ui/textarea.tsx";

type Look = { variant?: "default" | "outline" | "ghost"; size?: "default" | "sm" };
export type ButtonProps = ComponentProps<"button"> & Look;
export type LinkButtonProps = ComponentProps<"a"> & Look;
export type InputProps = Omit<ComponentProps<"input">, "size" | "color" | "defaultValue"> & { type?: "text" | "email" };
export type TextareaProps = Omit<ComponentProps<"textarea">, "color" | "defaultValue">;
export type SelectProps = { "aria-label": string; value: string; options: { value: string; label: string; disabled?: boolean }[]; onChange(value: string): void; placeholder?: string; disabled?: boolean };
export type CheckboxProps = { label: string; checked: boolean; onChange(checked: boolean): void };
export type BadgeProps = { variant?: "default" | "secondary" | "outline" | "success"; title?: string; children?: ReactNode };
export type SectionProps = { title: string; action?: ReactNode; children?: ReactNode };
/** Hide the children when closed instead of removing them, so a half-written reply isn't lost. */
export type CollapsibleProps = { title: string; badge?: ReactNode; open: boolean; onOpenChange(open: boolean): void; children?: ReactNode };
export type ProblemProps = { children: ReactNode };

/** Every part the pages are built from. Replace any of them with UiProvider. */
export type UiComponents = {
  Button: ComponentType<ButtonProps>;
  LinkButton: ComponentType<LinkButtonProps>;
  Input: ComponentType<InputProps>;
  Textarea: ComponentType<TextareaProps>;
  Select: ComponentType<SelectProps>;
  Checkbox: ComponentType<CheckboxProps>;
  Badge: ComponentType<BadgeProps>;
  Section: ComponentType<SectionProps>;
  Collapsible: ComponentType<CollapsibleProps>;
  Problem: ComponentType<ProblemProps>;
};

export const shadcn: UiComponents = {
  Button: ShadcnButton,
  LinkButton: ({ variant, size, className, children, ...props }) => <ShadcnButton asChild variant={variant} size={size} className={className}><a {...props}>{children}</a></ShadcnButton>,
  Input: ShadcnInput,
  Textarea: ShadcnTextarea,
  Select: ({ options, onChange, placeholder, value, ...props }) => (
    <div className="min-w-0 flex-1 *:data-[slot=native-select-wrapper]:w-full">
      <NativeSelect {...props} value={value} onChange={(event) => onChange(event.target.value)}>
        {!options.some((o) => o.value === value) && <NativeSelectOption value={value} disabled>{placeholder ?? "Choose"}</NativeSelectOption>}
        {options.map((o) => <NativeSelectOption key={o.value} value={o.value} disabled={o.disabled}>{o.label}</NativeSelectOption>)}
      </NativeSelect>
    </div>
  ),
  Checkbox: ({ label, checked, onChange }) => {
    const id = useId();
    return <div className="flex items-center gap-2"><ShadcnCheckbox id={id} checked={checked} onCheckedChange={(next) => onChange(next === true)} /><Label htmlFor={id}>{label}</Label></div>;
  },
  Badge: ({ variant = "secondary", ...props }) => variant === "success" ? <ShadcnBadge variant="secondary" className="max-w-full shrink bg-success text-success-foreground" {...props} /> : <ShadcnBadge variant={variant} className="max-w-full shrink" {...props} />,
  Section: ({ title, action, children }) => (
    <Card className="gap-3 py-4">
      <CardHeader className="items-center px-4"><CardTitle className="min-w-0 wrap-anywhere"><h2>{title}</h2></CardTitle>{action && <CardAction>{action}</CardAction>}</CardHeader>
      <CardContent className="grid grid-cols-1 gap-3 px-4 text-sm">{children}</CardContent>
    </Card>
  ),
  Collapsible: ({ title, badge, open, onOpenChange, children }) => (
    <ShadcnCollapsible open={open} onOpenChange={onOpenChange}>
      <Card className="gap-3 px-4 py-3 text-sm">
        <div className="flex items-center justify-between gap-2">
          <CollapsibleTrigger asChild><ShadcnButton type="button" variant="ghost" size="sm" className="group -ml-2 min-w-0 flex-1 justify-start px-2 font-semibold"><ChevronRightIcon aria-hidden="true" className="transition-transform group-data-[state=open]:rotate-90" /><span className="truncate">{title}</span></ShadcnButton></CollapsibleTrigger>
          {badge}
        </div>
        <CollapsibleContent forceMount hidden={!open} className="grid grid-cols-1 gap-3">{children}</CollapsibleContent>
      </Card>
    </ShadcnCollapsible>
  ),
  Problem: ({ children }) => <Alert variant="destructive"><AlertDescription>{children}</AlertDescription></Alert>,
};

const Kit = createContext(shadcn);

export function UiProvider({ components, children }: { components: Partial<UiComponents>; children: ReactNode }) {
  return <Kit.Provider value={{ ...useContext(Kit), ...components }}>{children}</Kit.Provider>;
}

export const Button = (props: ButtonProps) => { const { Button: Part } = useContext(Kit); return <Part type="button" {...props} />; };
export const LinkButton = (props: LinkButtonProps) => { const { LinkButton: Part } = useContext(Kit); return <Part {...props} />; };
export const Input = (props: InputProps) => { const { Input: Part } = useContext(Kit); return <Part {...props} />; };
export const Textarea = (props: TextareaProps) => { const { Textarea: Part } = useContext(Kit); return <Part {...props} />; };
export const Select = (props: SelectProps) => { const { Select: Part } = useContext(Kit); return <Part {...props} />; };
export const Checkbox = (props: CheckboxProps) => { const { Checkbox: Part } = useContext(Kit); return <Part {...props} />; };
export const Badge = (props: BadgeProps) => { const { Badge: Part } = useContext(Kit); return <Part {...props} />; };
export const Section = (props: SectionProps) => { const { Section: Part } = useContext(Kit); return <Part {...props} />; };
export const Collapsible = (props: CollapsibleProps) => { const { Collapsible: Part } = useContext(Kit); return <Part {...props} />; };
export const Problem = (props: ProblemProps) => { const { Problem: Part } = useContext(Kit); return props.children ? <Part {...props} /> : null; };
