import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { AdminUserCombobox } from "./admin-user-combobox";

const mockPopover = jest.fn();
const mockCommand = jest.fn();

jest.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
}));

jest.mock("@/components/ui/popover", () => ({
  Popover: ({
    children,
    ...props
  }: {
    children: ReactNode;
    onOpenChange?: (open: boolean) => void;
    open?: boolean;
  }) => {
    mockPopover(props);
    return <div>{children}</div>;
  },
  PopoverTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  PopoverContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
}));

jest.mock("@/components/ui/command", () => ({
  Command: ({
    children,
    ...props
  }: {
    children: ReactNode;
    shouldFilter?: boolean;
  }) => {
    mockCommand(props);
    return <div>{children}</div>;
  },
  CommandInput: ({
    value,
    onValueChange,
    placeholder,
  }: {
    value?: string;
    onValueChange?: (value: string) => void;
    placeholder?: string;
  }) => (
    <input
      placeholder={placeholder}
      value={value}
      onChange={event => onValueChange?.(event.target.value)}
    />
  ),
  CommandList: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CommandEmpty: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  CommandGroup: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  CommandItem: ({
    children,
    onSelect,
  }: {
    children: ReactNode;
    onSelect?: () => void;
  }) => (
    <button type="button" onClick={() => onSelect?.()}>
      {children}
    </button>
  ),
}));

const baseProps = {
  users: [
    {
      id: "user-1",
      email: "thomas@example.com",
      name: "Thomas Machado",
      monthStartDay: 5,
    },
  ],
  selectedUser: undefined,
  setSelectedUserId: jest.fn(),
  searchValue: "",
  setSearchValue: jest.fn(),
  isSearchingUsers: false,
  showSearchEmptyState: false,
  searchError: null,
};

describe("AdminUserCombobox", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("clears the search value when the popover closes", () => {
    render(<AdminUserCombobox {...baseProps} />);

    const popoverProps = mockPopover.mock.calls.at(-1)?.[0];
    act(() => {
      popoverProps?.onOpenChange?.(false);
    });

    expect(baseProps.setSearchValue).toHaveBeenCalledWith("");
  });

  it("updates selection, clears search, and closes after choosing a user", () => {
    render(<AdminUserCombobox {...baseProps} />);

    const popoverProps = mockPopover.mock.calls.at(-1)?.[0];
    act(() => {
      popoverProps?.onOpenChange?.(true);
    });

    expect(mockPopover.mock.calls.at(-1)?.[0]?.open).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /thomas machado/i }));

    expect(baseProps.setSelectedUserId).toHaveBeenCalledWith(
      "user-1",
      baseProps.users[0]
    );
    expect(baseProps.setSearchValue).toHaveBeenCalledWith("");

    const latestPopoverProps = mockPopover.mock.calls.at(-1)?.[0];
    expect(latestPopoverProps?.open).toBe(false);
  });

  it("disables cmdk built-in filtering because the hook already controls results", () => {
    render(<AdminUserCombobox {...baseProps} />);

    expect(mockCommand).toHaveBeenCalledWith(
      expect.objectContaining({ shouldFilter: false })
    );
  });

  it("renders the empty state only when the hook says it should", () => {
    const { rerender } = render(<AdminUserCombobox {...baseProps} />);

    expect(
      screen.queryByText("Nenhum usuário encontrado.")
    ).not.toBeInTheDocument();

    rerender(
      <AdminUserCombobox
        {...baseProps}
        users={[]}
        searchValue="legacy"
        showSearchEmptyState
      />
    );

    expect(screen.getByText("Nenhum usuário encontrado.")).toBeInTheDocument();
  });
});
