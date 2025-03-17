"use client";

import { useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  type ColumnDef,
  type ColumnFiltersState,
  type SortingState,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ArrowDownUp, ChevronDown, Search } from "lucide-react";

// Mock transaction data - would come from API in real application
const allTransactions = [
  {
    id: "t1",
    date: "2023-07-01",
    description: "Supermercado Extra",
    category: "Alimentação",
    amount: -352.47,
    bankName: "Banco do Brasil",
    type: "Débito",
  },
  {
    id: "t2",
    date: "2023-07-02",
    description: "Netflix",
    category: "Lazer",
    amount: -39.9,
    bankName: "Nubank",
    type: "Crédito",
  },
  {
    id: "t3",
    date: "2023-07-03",
    description: "Transferência recebida - João",
    category: "Transferência",
    amount: 500.0,
    bankName: "Itaú",
    type: "PIX",
  },
  {
    id: "t4",
    date: "2023-07-03",
    description: "Farmácia São Paulo",
    category: "Saúde",
    amount: -87.65,
    bankName: "Banco do Brasil",
    type: "Crédito",
  },
  {
    id: "t5",
    date: "2023-07-04",
    description: "Uber",
    category: "Transporte",
    amount: -28.45,
    bankName: "Nubank",
    type: "Crédito",
  },
  {
    id: "t6",
    date: "2023-07-05",
    description: "Aluguel",
    category: "Moradia",
    amount: -1500.0,
    bankName: "Itaú",
    type: "Débito",
  },
  {
    id: "t7",
    date: "2023-07-06",
    description: "Salário",
    category: "Renda",
    amount: 5000.0,
    bankName: "Banco do Brasil",
    type: "Transferência",
  },
  {
    id: "t8",
    date: "2023-07-07",
    description: "Restaurante Sabor Brasil",
    category: "Alimentação",
    amount: -142.7,
    bankName: "Nubank",
    type: "Crédito",
  },
  {
    id: "t9",
    date: "2023-07-10",
    description: "Academia",
    category: "Saúde",
    amount: -99.9,
    bankName: "Itaú",
    type: "Débito",
  },
  {
    id: "t10",
    date: "2023-07-12",
    description: "Pagamento - Maria",
    category: "Transferência",
    amount: -250.0,
    bankName: "Banco do Brasil",
    type: "PIX",
  },
];

// Filter transactions by bank
const bankTransactions = {
  bb: allTransactions.filter((t) => t.bankName === "Banco do Brasil"),
  nubank: allTransactions.filter((t) => t.bankName === "Nubank"),
  itau: allTransactions.filter((t) => t.bankName === "Itaú"),
};

// Custom column definitions for our table
const columns: ColumnDef<(typeof allTransactions)[0]>[] = [
  {
    accessorKey: "date",
    header: "Data",
    cell: ({ row }) => {
      const date = new Date(row.getValue("date"));
      return <div>{date.toLocaleDateString("pt-BR")}</div>;
    },
  },
  {
    accessorKey: "description",
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        >
          Descrição
          <ArrowDownUp className="ml-2 h-4 w-4" />
        </Button>
      );
    },
  },
  {
    accessorKey: "category",
    header: "Categoria",
  },
  {
    accessorKey: "bankName",
    header: "Banco",
  },
  {
    accessorKey: "type",
    header: "Tipo",
  },
  {
    accessorKey: "amount",
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
          className="float-right"
        >
          Valor
          <ArrowDownUp className="ml-2 h-4 w-4" />
        </Button>
      );
    },
    cell: ({ row }) => {
      const amount = Number.parseFloat(row.getValue("amount"));
      const formatted = new Intl.NumberFormat("pt-BR", {
        style: "currency",
        currency: "BRL",
      }).format(amount);

      return (
        <div
          className={`text-right font-medium ${
            amount < 0 ? "text-red-500" : "text-green-500"
          }`}
        >
          {formatted}
        </div>
      );
    },
  },
];

// Reusable DataTable component
function DataTable({ data }: { data: typeof allTransactions }) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);

  const table = useReactTable({
    data,
    columns,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    state: {
      sorting,
      columnFilters,
    },
  });

  return (
    <div>
      <div className="flex items-center py-4">
        <div className="relative w-full md:w-80">
          <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Buscar transações..."
            value={
              (table.getColumn("description")?.getFilterValue() as string) ?? ""
            }
            onChange={(event) =>
              table.getColumn("description")?.setFilterValue(event.target.value)
            }
            className="pl-8"
          />
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="ml-auto">
              Filtros <ChevronDown className="ml-2 h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Filtrar por categoria</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {[
              "Alimentação",
              "Moradia",
              "Transporte",
              "Lazer",
              "Saúde",
              "Renda",
              "Transferência",
            ].map((category) => (
              <DropdownMenuCheckboxItem
                key={category}
                checked={
                  table.getColumn("category")?.getFilterValue() === category
                }
                onCheckedChange={(value) => {
                  if (value) {
                    table.getColumn("category")?.setFilterValue(category);
                  } else {
                    table.getColumn("category")?.setFilterValue(null);
                  }
                }}
              >
                {category}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  return (
                    <TableHead key={header.id}>
                      {header.isPlaceholder
                        ? null
                        : flexRender(
                            header.column.columnDef.header,
                            header.getContext(),
                          )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows?.length ? (
              table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  data-state={row.getIsSelected() && "selected"}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext(),
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  className="h-24 text-center"
                >
                  Nenhuma transação encontrada.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <div className="flex items-center justify-end space-x-2 py-4">
        <Button
          variant="outline"
          size="sm"
          onClick={() => table.previousPage()}
          disabled={!table.getCanPreviousPage()}
        >
          Anterior
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => table.nextPage()}
          disabled={!table.getCanNextPage()}
        >
          Próximo
        </Button>
      </div>
    </div>
  );
}

export function RecentTransactions() {
  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle>Transações Recentes</CardTitle>
        <CardDescription>
          Visualize e filtre todas as suas transações
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="all">
          <TabsList className="mb-4">
            <TabsTrigger value="all">Todas</TabsTrigger>
            <TabsTrigger value="bb">Banco do Brasil</TabsTrigger>
            <TabsTrigger value="nubank">Nubank</TabsTrigger>
            <TabsTrigger value="itau">Itaú</TabsTrigger>
          </TabsList>
          <TabsContent value="all">
            <DataTable data={allTransactions} />
          </TabsContent>
          <TabsContent value="bb">
            <DataTable data={bankTransactions.bb} />
          </TabsContent>
          <TabsContent value="nubank">
            <DataTable data={bankTransactions.nubank} />
          </TabsContent>
          <TabsContent value="itau">
            <DataTable data={bankTransactions.itau} />
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
