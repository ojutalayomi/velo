import { createRoot } from "react-dom/client";

import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  FullscreenSheet,
  FullscreenSheetContent,
  FullscreenSheetTitle,
  FullscreenSheetTrigger,
} from "@/components/ui/fullscreen-sheet";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

// The page under test is the last of three entries, so leaving it by mistake shows in the address.
if (!location.hash) {
  history.replaceState({}, "", "#start");
  history.pushState({}, "", "#before");
  history.pushState({}, "", "#page");
}

const Inside = ({ name }) => <p data-inside={name}>{name} content</p>;

createRoot(document.getElementById("root")).render(
  <div style={{ display: "grid", gap: 12, padding: 20, justifyItems: "start" }}>
    <Dialog>
      <DialogTrigger id="dialog">Dialog</DialogTrigger>
      <DialogContent>
        <DialogTitle>Dialog</DialogTitle>
        <Inside name="dialog" />
      </DialogContent>
    </Dialog>
    <AlertDialog>
      <AlertDialogTrigger id="alert">Alert</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogTitle>Alert</AlertDialogTitle>
        <Inside name="alert" />
      </AlertDialogContent>
    </AlertDialog>
    <Drawer>
      <DrawerTrigger id="drawer">Drawer</DrawerTrigger>
      <DrawerContent>
        <DrawerTitle>Drawer</DrawerTitle>
        <Inside name="drawer" />
        <Dialog>
          <DialogTrigger id="nested">Nested</DialogTrigger>
          <DialogContent>
            <DialogTitle>Nested</DialogTitle>
            <Inside name="nested" />
          </DialogContent>
        </Dialog>
      </DrawerContent>
    </Drawer>
    <Popover>
      <PopoverTrigger id="popover">Popover</PopoverTrigger>
      <PopoverContent>
        <Inside name="popover" />
      </PopoverContent>
    </Popover>
    <DropdownMenu>
      <DropdownMenuTrigger id="menu">Menu</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem id="go" onClick={() => history.pushState({}, "", "#settings")}>
          Settings
        </DropdownMenuItem>
        <Inside name="menu" />
      </DropdownMenuContent>
    </DropdownMenu>
    <Select items={{ a: "First", b: "Second" }} defaultValue="a">
      <SelectTrigger id="select">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="a">First</SelectItem>
        <SelectItem value="b">
          <span data-inside="select">Second</span>
        </SelectItem>
      </SelectContent>
    </Select>
    <FullscreenSheet>
      <FullscreenSheetTrigger id="sheet">Sheet</FullscreenSheetTrigger>
      <FullscreenSheetContent>
        <FullscreenSheetTitle>Sheet</FullscreenSheetTitle>
        <Inside name="sheet" />
      </FullscreenSheetContent>
    </FullscreenSheet>
  </div>
);
