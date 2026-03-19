# UI Component Catalog

You MUST use these pre-installed shadcn/ui components. Do NOT create custom components that duplicate this functionality.

## Import Pattern
All components import from `@/components/ui/[component-name]`.
Example: `import { Button } from "@/components/ui/button"`

## Available Components

### Buttons & Actions
- **Button**: `<Button variant="default|destructive|outline|secondary|ghost|link" size="default|sm|lg|icon">Label</Button>`
- **Toggle**: `<Toggle pressed={bool} onPressedChange={fn}>Content</Toggle>`

### Layout & Containers
- **Card**: `<Card><CardHeader><CardTitle>Title</CardTitle><CardDescription>Desc</CardDescription></CardHeader><CardContent>Body</CardContent><CardFooter>Footer</CardFooter></Card>`
- **Separator**: `<Separator orientation="horizontal|vertical" />`
- **ScrollArea**: `<ScrollArea className="h-[200px]">Content<ScrollBar orientation="vertical"/></ScrollArea>`
- **Tabs**: `<Tabs defaultValue="tab1"><TabsList><TabsTrigger value="tab1">Tab 1</TabsTrigger></TabsList><TabsContent value="tab1">Content</TabsContent></Tabs>`
- **Accordion**: `<Accordion type="single|multiple" collapsible><AccordionItem value="item-1"><AccordionTrigger>Title</AccordionTrigger><AccordionContent>Content</AccordionContent></AccordionItem></Accordion>`

### Forms & Inputs
- **Input**: `<Input type="text|email|password|number" placeholder="..." value={val} onChange={fn} />`
- **Label**: `<Label htmlFor="input-id">Label text</Label>`
- **Textarea**: `<Textarea placeholder="..." value={val} onChange={fn} />`
- **Select**: `<Select value={val} onValueChange={fn}><SelectTrigger><SelectValue placeholder="Choose..."/></SelectTrigger><SelectContent><SelectItem value="opt1">Option 1</SelectItem></SelectContent></Select>`
- **Checkbox**: `<Checkbox checked={bool} onCheckedChange={fn} />`
- **Switch**: `<Switch checked={bool} onCheckedChange={fn} />`
- **Slider**: `<Slider value={[num]} onValueChange={fn} min={0} max={100} step={1} />`

### Feedback & Overlays
- **Dialog**: `<Dialog open={bool} onOpenChange={fn}><DialogTrigger asChild><Button>Open</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>Title</DialogTitle><DialogDescription>Description</DialogDescription></DialogHeader>Body<DialogFooter><Button>Action</Button></DialogFooter></DialogContent></Dialog>`
- **AlertDialog**: `<AlertDialog><AlertDialogTrigger asChild><Button>Delete</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Are you sure?</AlertDialogTitle><AlertDialogDescription>This cannot be undone.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction>Continue</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>`
- **Sheet**: `<Sheet><SheetTrigger asChild><Button>Open</Button></SheetTrigger><SheetContent side="right"><SheetHeader><SheetTitle>Title</SheetTitle></SheetHeader>Content</SheetContent></Sheet>`
- **Tooltip**: `<TooltipProvider><Tooltip><TooltipTrigger asChild><Button>Hover me</Button></TooltipTrigger><TooltipContent><p>Tooltip text</p></TooltipContent></Tooltip></TooltipProvider>`
- **Toast**: `import { toast } from "sonner"; toast("Message"); toast.success("Done"); toast.error("Failed");`
- **Badge**: `<Badge variant="default|secondary|destructive|outline">Text</Badge>`
- **Progress**: `<Progress value={percent} />`
- **Skeleton**: `<Skeleton className="h-4 w-[200px]" />`

### Data Display
- **Table**: `<Table><TableHeader><TableRow><TableHead>Col</TableHead></TableRow></TableHeader><TableBody><TableRow><TableCell>Data</TableCell></TableRow></TableBody></Table>`
- **Avatar**: `<Avatar><AvatarImage src="url" alt="name" /><AvatarFallback>AB</AvatarFallback></Avatar>`

### Navigation & Menus
- **DropdownMenu**: `<DropdownMenu><DropdownMenuTrigger asChild><Button>Menu</Button></DropdownMenuTrigger><DropdownMenuContent><DropdownMenuLabel>Actions</DropdownMenuLabel><DropdownMenuSeparator/><DropdownMenuItem>Item</DropdownMenuItem></DropdownMenuContent></DropdownMenu>`

## Utility Function
```typescript
import { cn } from "@/lib/utils"
// Merge Tailwind classes conditionally:
<div className={cn("base-class", isActive && "active-class")} />
```

## Rules
- ALWAYS import components from `@/components/ui/[name]`. These files exist in every project.
- Do NOT recreate Table, Dialog, Form, etc. from scratch. Use the components above.
- For icons, use `lucide-react`: `import { Icon } from "lucide-react"`.
- For animations, use `framer-motion`.
- For toast notifications, use `sonner` (already configured).
