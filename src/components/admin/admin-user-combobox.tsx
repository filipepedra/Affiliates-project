"use client";

import { useState } from "react";
import { ChevronsUpDown } from "lucide-react";
import { SerializedAdminUser } from "@/lib/serializers";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

interface AdminUserComboboxProps {
  users: SerializedAdminUser[];
  selectedUser?: SerializedAdminUser;
  setSelectedUserId: (
    nextUserId?: string,
    nextUser?: SerializedAdminUser
  ) => void;
  searchValue: string;
  setSearchValue: (value: string) => void;
  isSearchingUsers: boolean;
  searchError: Error | null;
  showSearchEmptyState: boolean;
  triggerClassName?: string;
}

function formatUserLabel(user: SerializedAdminUser) {
  return `${user.email}${user.name ? ` — ${user.name}` : ""}`;
}

export function AdminUserCombobox({
  users,
  selectedUser,
  setSelectedUserId,
  searchValue,
  setSearchValue,
  isSearchingUsers,
  searchError,
  showSearchEmptyState,
  triggerClassName,
}: AdminUserComboboxProps) {
  const [open, setOpen] = useState(false);

  return (
    <Popover
      open={open}
      onOpenChange={nextOpen => {
        setOpen(nextOpen);

        if (!nextOpen) {
          setSearchValue("");
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn("w-full justify-between font-normal", triggerClassName)}
          disabled={users.length === 0 && !selectedUser}
        >
          <span className="truncate">
            {selectedUser
              ? formatUserLabel(selectedUser)
              : "Selecione um usuário"}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[var(--radix-popover-trigger-width)] p-0"
      >
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Busque por nome ou e-mail..."
            value={searchValue}
            onValueChange={setSearchValue}
          />
          <CommandList>
            {isSearchingUsers ? (
              <div className="py-6 text-center text-sm text-muted-foreground">
                Buscando usuários...
              </div>
            ) : null}
            {!isSearchingUsers && showSearchEmptyState ? (
              <CommandEmpty>
                {searchError
                  ? "Não foi possível buscar usuários."
                  : "Nenhum usuário encontrado."}
              </CommandEmpty>
            ) : null}
            <CommandGroup>
              {users.map(user => (
                <CommandItem
                  key={user.id}
                  value={`${user.email} ${user.name ?? ""}`}
                  onSelect={() => {
                    setSelectedUserId(user.id, user);
                    setSearchValue("");
                    setOpen(false);
                  }}
                >
                  <span className="truncate">{formatUserLabel(user)}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
