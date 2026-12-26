import type { ReactNode } from "react";
import { Badge, Button, Callout, Card, Checkbox, Flex, Heading, Select, Text, TextArea, TextField, Theme } from "@radix-ui/themes";
import { UiProvider, type UiComponents } from "@support-hub/ui";

const looks = { default: "solid", secondary: "soft", outline: "outline", ghost: "soft" } as const;

const components: UiComponents = {
  Button: ({ variant = "default", size, color: _color, ...props }) => <Button variant={looks[variant]} size={size === "sm" ? "1" : "2"} {...props} />,
  LinkButton: ({ variant = "default", size, className, children, ...props }) => <Button asChild variant={looks[variant]} size={size === "sm" ? "1" : "2"} className={className}><a {...props}>{children}</a></Button>,
  Input: ({ value, ...props }) => <TextField.Root value={value as string} {...props} />,
  Textarea: ({ value, ...props }) => <TextArea value={value as string} {...props} />,
  Select: ({ options, onChange, placeholder, value, disabled, "aria-label": label }) => (
    <Select.Root value={value} onValueChange={onChange} disabled={disabled}>
      <Select.Trigger aria-label={label} placeholder={placeholder} />
      <Select.Content>{options.map((o) => <Select.Item key={o.value} value={o.value} disabled={o.disabled}>{o.label}</Select.Item>)}</Select.Content>
    </Select.Root>
  ),
  Checkbox: ({ label, checked, onChange }) => <Text as="label" size="2"><Flex gap="2" align="center"><Checkbox checked={checked} onCheckedChange={(next) => onChange(next === true)} />{label}</Flex></Text>,
  Badge: ({ variant = "secondary", title, children }) => variant === "success" ? <Badge color="blue" title={title}>{children}</Badge> : <Badge variant={looks[variant]} title={title}>{children}</Badge>,
  Section: ({ title, action, children }) => <Card size="2"><Flex justify="between" align="center" mb="3"><Heading as="h2" size="4">{title}</Heading>{action}</Flex><div className="grid grid-cols-1 gap-3">{children}</div></Card>,
  Collapsible: ({ title, badge, open, onOpenChange, children }) => (
    <Card size="2">
      <Flex justify="between" align="center"><Button type="button" variant="ghost" aria-expanded={open} onClick={() => onOpenChange(!open)}>{open ? "−" : "+"} {title}</Button>{badge}</Flex>
      <div hidden={!open} className="mt-3 grid grid-cols-1 gap-3">{children}</div>
    </Card>
  ),
  Problem: ({ children }) => <Callout.Root color="red" role="alert"><Callout.Text>{children}</Callout.Text></Callout.Root>,
};

export const CustomUi = ({ children }: { children: ReactNode }) => <Theme accentColor="grass" radius="large"><UiProvider components={components}>{children}</UiProvider></Theme>;
