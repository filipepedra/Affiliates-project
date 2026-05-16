import type { Meta, StoryObj } from "@storybook/nextjs";
import {
  ArrowDownToLine,
  ArrowUpRight,
  BarChart3,
  Bell,
  CreditCard,
  Landmark,
  LayoutGrid,
  PiggyBank,
  Send,
  TrendingDown,
  TrendingUp,
  UserRound,
  Wallet,
} from "lucide-react";
import { Bank as PhosphorBank } from "@phosphor-icons/react";
import { BankLogo } from "@/components/bank-logo";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { Logo } from "@/components/logo";
import { TellerButton } from "@/components/teller-button";
import { formatCurrency } from "@/lib/utils";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";

type MockAccount = {
  id: string;
  bankName: string;
  shortName: string;
  balance: number;
  logo?: string;
};

const mockAccounts: MockAccount[] = [
  {
    id: "1",
    bankName: "Nubank",
    shortName: "Nu",
    balance: 7820.35,
  },
  {
    id: "2",
    bankName: "Itau Unibanco",
    shortName: "Itau",
    balance: 4132.7,
  },
];

const mockCreditCardSummary = {
  totalBill: 1540.9,
  totalLimit: 42176.43,
};

function HomeOverviewMock({ accounts }: { accounts: MockAccount[] }) {
  const totalBalance = accounts.reduce(
    (sum, account) => sum + account.balance,
    0
  );

  if (!accounts.length) {
    return (
      <Card className="shadow-none rounded-3xl overflow-hidden">
        <CardHeader>
          <CardTitle>Contas Bancárias</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Nenhuma conta conectada
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="shadow-none rounded-3xl overflow-hidden">
      <CardHeader className="pb-8">
        <CardTitle className="flex items-center justify-center relative">
          <div className="flex flex-col items-center">
            <span className="text-lg font-normal pt-8">Saldo total</span>
            <span className="text-3xl font-bold">
              {formatCurrency(totalBalance)}
            </span>
          </div>
          <ArrowUpRight className="h-7 w-7 text-black absolute top-0 right-0" />
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-row gap-16 justify-center mb-8 max-w-[500px] mx-auto">
          <div className="space-y-3">
            <div className="flex items-center gap-1">
              <BarChart3 className="h-5 w-5 text-muted-foreground" />
              <span className="text-muted-foreground font-normal">
                Análises
              </span>
            </div>
            <div className="space-y-2">
              <div className="flex flex-col">
                <span className="text-muted-foreground text-sm">Receitas</span>
                <div className="flex items-center gap-1">
                  <TrendingUp className="h-4 w-4 text-green-500" />
                  <span className="text-green-500 font-medium text-sm">
                    R$ 8.200,00
                  </span>
                </div>
              </div>
              <div className="flex flex-col">
                <span className="text-muted-foreground text-sm">Gastos</span>
                <div className="flex items-center gap-1">
                  <TrendingDown className="h-4 w-4 text-red-500" />
                  <span className="text-red-500 font-medium text-sm">
                    R$ 3.950,00
                  </span>
                </div>
              </div>
            </div>
          </div>
          <div className="space-y-3">
            <div className="flex items-center gap-1">
              <CreditCard className="h-5 w-5 text-muted-foreground" />
              <span className="text-muted-foreground font-normal">Cartões</span>
            </div>
            <div className="space-y-2">
              <div className="flex flex-col">
                <span className="text-muted-foreground text-sm">Fatura</span>
                <span className="font-medium text-sm">
                  {formatCurrency(mockCreditCardSummary.totalBill)}
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-muted-foreground text-sm">Limite</span>
                <span className="font-medium text-sm">
                  {formatCurrency(mockCreditCardSummary.totalLimit)}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          {accounts.map(account => (
            <div
              key={account.id}
              className="flex items-center justify-between rounded-lg border p-4 bg-white max-w-[400px] mx-auto"
            >
              <div className="flex items-center space-x-4">
                <BankLogo
                  logo={account.logo}
                  name={account.shortName}
                  size="lg"
                />
                <p className="font-medium">{account.bankName}</p>
              </div>
              <p className="font-medium">{formatCurrency(account.balance)}</p>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function HomeScreenStory({
  showWelcome,
  accounts,
}: {
  showWelcome: boolean;
  accounts: MockAccount[];
}) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: false,
          },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <div className="flex min-h-screen flex-col bg-background">
        <header className="sticky top-0 z-40 border-b bg-background">
          <div className="container px-3 md:px-8 flex h-16 items-center justify-between py-4">
            <div className="flex items-center md:hidden">
              <Logo />
            </div>
            <div className="hidden md:flex items-center">
              <Logo />
            </div>
            <div className="h-8 w-8 rounded-full bg-muted" />
          </div>
        </header>

        <main className="flex-1 container px-6 md:px-12 py-14 md:py-20 pb-32 flex flex-col">
          <div className="flex-1 flex flex-col w-full md:w-1/2 md:mx-auto">
            {showWelcome ? (
              <EmptyState
                icon={<PhosphorBank className="h-6 w-6" />}
                titleText="Conecte sua primeira conta"
                bodyText="Conecte seu banco para começar a acompanhar suas finanças no Teller."
                ctaText="Conectar banco"
                ctaFunction={() => undefined}
              />
            ) : null}
            <HomeOverviewMock accounts={accounts} />
          </div>
        </main>

        <div className="fixed bottom-9 md:bottom-12 left-1/2 transform -translate-x-1/2 z-50">
          <TellerButton />
        </div>
      </div>
    </QueryClientProvider>
  );
}

function HomeConceptWalletStory() {
  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,#eef4ff_5%,#f7f9fc_45%,#f4f7fb_100%)]">
      <div className="mx-auto max-w-md">
        <section className="bg-white/90 p-6 shadow-[0_20px_60px_rgba(15,23,42,0.10)] backdrop-blur-sm">
          <header className="mb-5 flex items-center justify-between">
            <button className="rounded-2xl bg-neutral-100 p-3 text-neutral-700">
              <LayoutGrid className="h-4 w-4" />
            </button>
            <div className="text-center">
              <div className="mb-1 flex justify-center">
                <Logo linkToHome={false} />
              </div>
              <p className="text-sm text-neutral-500">Olá, Thomas</p>
            </div>
            <button className="rounded-2xl bg-neutral-100 p-3 text-neutral-700">
              <UserRound className="h-4 w-4" />
            </button>
          </header>

          <article className="mb-5 rounded-[28px] bg-gradient-to-br from-primary via-blue-600 to-blue-500 p-5 text-white">
            <div className="mb-6 flex items-center justify-between">
              <p className="text-sm text-blue-100">Saldo principal</p>
              <CreditCard className="h-4 w-4 text-blue-100" />
            </div>
            <p className="text-4xl font-bold tracking-tight">R$ 11.953,05</p>
            <p className="mt-3 text-sm text-blue-100">Conta final • 8899</p>
          </article>

          <div className="grid grid-cols-3 gap-3">
            {[
              { icon: Send, label: "Transferir" },
              { icon: ArrowDownToLine, label: "Receber" },
              { icon: ArrowUpRight, label: "Pagar" },
            ].map(item => (
              <button
                key={item.label}
                className="rounded-2xl border bg-white p-3 text-center"
              >
                <item.icon className="mx-auto mb-2 h-4 w-4 text-neutral-700" />
                <span className="text-xs text-neutral-700">{item.label}</span>
              </button>
            ))}
          </div>

          <div className="mt-7">
            <header className="mb-6 flex items-center justify-between">
              <h3 className="text-xl font-semibold tracking-tight text-neutral-900">
                Estatísticas
              </h3>
              <button className="rounded-full bg-neutral-100 p-2 text-neutral-700">
                <Bell className="h-4 w-4" />
              </button>
            </header>

            <div className="mb-6 flex gap-2 overflow-x-auto pb-2">
              {["Todos", "Mercado", "Moradia", "Transporte"].map(
                (chip, idx) => (
                  <button
                    key={chip}
                    className={`rounded-full px-4 py-2 text-sm ${
                      idx === 0
                        ? "bg-primary text-white"
                        : "bg-neutral-100 text-neutral-700"
                    }`}
                  >
                    {chip}
                  </button>
                )
              )}
            </div>

            <div className="mb-4 grid grid-cols-2 gap-3">
              <article className="rounded-3xl bg-neutral-50 p-4">
                <p className="text-sm text-neutral-500">Receitas</p>
                <p className="mt-2 text-3xl font-bold tracking-tight text-neutral-900">
                  R$ 8.200
                </p>
                <div className="mt-4 h-3 rounded-full bg-neutral-200">
                  <div className="h-full w-3/4 rounded-full bg-primary" />
                </div>
              </article>
              <article className="rounded-3xl bg-neutral-50 p-4">
                <p className="text-sm text-neutral-500">Saídas</p>
                <p className="mt-2 text-3xl font-bold tracking-tight text-neutral-900">
                  R$ 3.950
                </p>
                <div className="mt-4 h-3 rounded-full bg-neutral-200">
                  <div className="h-full w-1/3 rounded-full bg-slate-700" />
                </div>
              </article>
            </div>

            <article className="rounded-3xl border bg-white p-4">
              <p className="mb-3 text-sm font-medium text-neutral-700">
                Categorias em destaque
              </p>
              <div className="space-y-3">
                {[
                  {
                    label: "Mercado",
                    value: "R$ 1.240",
                    color: "bg-primary",
                    icon: PiggyBank,
                  },
                  {
                    label: "Contas da casa",
                    value: "R$ 980",
                    color: "bg-blue-500",
                    icon: Landmark,
                  },
                  {
                    label: "Lazer",
                    value: "R$ 460",
                    color: "bg-slate-600",
                    icon: BarChart3,
                  },
                ].map(item => (
                  <div key={item.label} className="flex items-center gap-3">
                    <span
                      className={`inline-flex rounded-xl p-2 text-white ${item.color}`}
                    >
                      <item.icon className="h-4 w-4" />
                    </span>
                    <div className="flex-1">
                      <p className="text-sm font-medium text-neutral-900">
                        {item.label}
                      </p>
                    </div>
                    <p className="text-sm font-semibold text-neutral-900">
                      {item.value}
                    </p>
                  </div>
                ))}
              </div>
            </article>
          </div>

          <nav className="mt-7 flex items-center justify-between rounded-3xl bg-white p-2 shadow-[0_10px_40px_rgba(15,23,42,0.12)]">
            {[
              { icon: Wallet, label: "Home", active: true },
              { icon: BarChart3, label: "Análises", active: false },
              { icon: Send, label: "Pix", active: false },
              { icon: LayoutGrid, label: "Menu", active: false },
            ].map(item => (
              <button
                key={item.label}
                className={`flex flex-1 items-center justify-center gap-2 rounded-2xl px-3 py-3 text-sm ${
                  item.active ? "bg-primary text-white" : "text-neutral-500"
                }`}
              >
                <item.icon className="h-4 w-4" />
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        </section>
      </div>
    </div>
  );
}

function HomeConceptNeoStory() {
  return (
    <div className="min-h-screen bg-black p-0 text-white">
      <div className="mx-auto min-h-screen w-full max-w-[430px] bg-black">
        <section className="rounded-b-[42px] bg-gradient-to-br from-blue-100 via-indigo-100 to-cyan-100 px-7 pb-10 pt-6 text-slate-900">
          <header className="mb-10 flex items-center justify-between">
            <div className="text-left">
              <div className="mb-2">
                <Logo linkToHome={false} />
              </div>
              <p className="text-3xl font-semibold leading-tight">
                Oi Thomas!
                <br />
                <span className="text-slate-500">
                  Bem-vindo a sua carteira.
                </span>
              </p>
            </div>
            <div className="flex gap-3">
              <button className="rounded-full bg-white/60 p-3">
                <LayoutGrid className="h-5 w-5 text-slate-700" />
              </button>
              <button className="rounded-full bg-white/60 p-3">
                <Bell className="h-5 w-5 text-slate-700" />
              </button>
            </div>
          </header>

          <div className="mb-5 flex justify-center">
            <span className="rounded-2xl bg-white px-4 py-2 text-xl font-medium shadow-sm">
              BRL
            </span>
          </div>

          <p className="text-center text-7xl font-bold tracking-tight">
            11.953
          </p>
          <p className="mt-2 text-center text-2xl text-slate-500">,05</p>

          <div className="mt-6 flex justify-center">
            <span className="rounded-full bg-primary px-6 py-3 text-xl font-semibold text-white shadow-lg">
              +2,10%
            </span>
          </div>
        </section>

        <section className="px-6 pb-8 pt-6">
          <div className="mb-6 grid grid-cols-3 gap-3">
            <button className="rounded-3xl bg-slate-700 px-4 py-5 text-center text-3xl font-medium text-white">
              Enviar
            </button>
            <button className="rounded-3xl bg-slate-100 px-4 py-5 text-center text-3xl font-medium text-slate-900">
              Pix
            </button>
            <button className="rounded-3xl bg-slate-700 px-4 py-5 text-center text-3xl font-medium text-white">
              Pedir
            </button>
          </div>

          <article className="rounded-t-[36px] bg-slate-100 p-6 text-slate-900">
            <div className="mb-7 grid grid-cols-2 gap-5">
              <div>
                <p className="mb-4 text-4xl font-semibold">Enviar de novo</p>
                <div className="grid grid-cols-2 gap-3">
                  {["TM", "AN", "JP", "+"].map(name => (
                    <div
                      key={name}
                      className="flex h-20 items-center justify-center rounded-3xl bg-white text-2xl font-semibold text-slate-700"
                    >
                      {name}
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-4 text-4xl font-semibold">Sua receita</p>
                <div className="rounded-3xl bg-white p-4">
                  <p className="text-2xl text-slate-500">Este mês</p>
                  <p className="mt-1 text-5xl font-bold">R$ 2.432,43</p>
                  <div className="mt-4 flex h-20 items-end gap-2">
                    {[40, 58, 84, 90, 66, 52].map((h, idx) => (
                      <span
                        key={`${h}-${idx}`}
                        className="block flex-1 rounded-t-xl bg-primary/80"
                        style={{ height: `${h}%` }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="mb-4 flex items-center justify-between">
              <h4 className="text-5xl font-semibold">Atividade recente</h4>
              <ArrowUpRight className="h-8 w-8 rotate-45 text-slate-700" />
            </div>

            <div className="space-y-3">
              {[
                { title: "Mercado", time: "11:40", amount: "-R$ 150" },
                { title: "Transferência", time: "10:48", amount: "+R$ 200" },
              ].map(item => (
                <div
                  key={item.title}
                  className="flex items-center justify-between rounded-3xl bg-white p-4"
                >
                  <div className="flex items-center gap-3">
                    <div className="rounded-full bg-slate-100 p-3">
                      <Send className="h-5 w-5 text-slate-700" />
                    </div>
                    <div>
                      <p className="text-3xl font-semibold">{item.title}</p>
                      <p className="text-xl text-slate-500">{item.time}</p>
                    </div>
                  </div>
                  <p className="text-3xl font-semibold">{item.amount}</p>
                </div>
              ))}
            </div>
          </article>
        </section>
      </div>
    </div>
  );
}

function HomeConceptOriginStory() {
  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <div className="mx-auto min-h-screen w-full max-w-[430px] bg-slate-100">
        <header className="flex items-center justify-between px-4 pb-4 pt-5">
          <button className="h-11 w-11 rounded-full border-2 border-primary text-sm font-semibold text-primary">
            TM
          </button>
          <Logo linkToHome={false} />
          <button className="rounded-full p-2 text-primary">
            <LayoutGrid className="h-6 w-6" />
          </button>
        </header>

        <main className="px-4 pb-24">
          <section className="mb-4 rounded-3xl bg-blue-100 p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-full border-4 border-white bg-white text-base font-semibold text-primary">
                1/4
              </div>
              <div className="flex-1">
                <p className="text-xl font-semibold leading-tight">
                  Complete sua conta
                </p>
                <p className="text-base text-slate-600">
                  Termine a configuração Teller
                </p>
              </div>
              <ArrowUpRight className="h-5 w-5 rotate-45 text-slate-700" />
            </div>
          </section>

          <section className="rounded-[28px] border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-5 flex items-center justify-between">
              <p className="text-xs font-semibold tracking-[0.2em] text-slate-500">
                PATRIMÔNIO
              </p>
              <Bell className="h-5 w-5 text-slate-400" />
            </div>

            <div className="mb-5 flex items-center justify-between">
              <div>
                <p className="text-5xl font-bold tracking-tight">R$ 41</p>
                <p className="text-base text-slate-500">+R$ 0 (0%)</p>
              </div>
              <button className="rounded-full bg-primary p-3 text-white">
                <Send className="h-6 w-6" />
              </button>
            </div>

            <div className="mb-5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center">
              <p className="text-sm text-slate-500">
                Seu gráfico de patrimônio ganha precisão conforme você usa a
                conta.
              </p>
            </div>

            <div className="mb-5 flex gap-2">
              {["1S", "1M", "3M", "YTD", "ALL"].map((period, idx) => (
                <button
                  key={period}
                  className={`rounded-full px-4 py-2 text-sm font-semibold ${
                    idx === 0
                      ? "border-2 border-primary text-primary"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {period}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <article className="rounded-2xl bg-slate-50 p-4">
                <p className="text-lg font-semibold">Ativos</p>
                <p className="mt-1 text-3xl font-bold text-primary">R$ 9.207</p>
              </article>
              <article className="rounded-2xl bg-slate-50 p-4">
                <p className="text-lg font-semibold text-slate-500">Passivos</p>
                <p className="mt-1 text-3xl font-bold text-slate-700">R$ 965</p>
              </article>
            </div>
          </section>
        </main>

        <nav className="fixed bottom-0 left-1/2 w-full max-w-[430px] -translate-x-1/2 border-t border-slate-200 bg-white px-2 py-2">
          <div className="grid grid-cols-6 gap-1">
            {[
              { label: "Home", icon: Wallet, active: true },
              { label: "Gastos", icon: CreditCard, active: false },
              { label: "Carteira", icon: PiggyBank, active: false },
              { label: "Investir", icon: TrendingUp, active: false },
              { label: "Metas", icon: Landmark, active: false },
              { label: "Mais", icon: LayoutGrid, active: false },
            ].map(item => (
              <button
                key={item.label}
                className={`rounded-xl px-1 py-2 text-center ${
                  item.active ? "bg-slate-100 text-primary" : "text-slate-500"
                }`}
              >
                <item.icon className="mx-auto h-5 w-5" />
                <span className="mt-1 block text-[10px] font-medium">
                  {item.label}
                </span>
              </button>
            ))}
          </div>
        </nav>
      </div>
    </div>
  );
}

type HomePrototypeView =
  | "primeiraConexao"
  | "comContas"
  | "wallet"
  | "neo"
  | "origin";

function HomePrototypeStory() {
  const [view, setView] = useState<HomePrototypeView>("primeiraConexao");

  const viewOptions: Array<{ key: HomePrototypeView; label: string }> = [
    { key: "primeiraConexao", label: "Primeira conexao" },
    { key: "comContas", label: "Com contas" },
    { key: "wallet", label: "Conceito Wallet" },
    { key: "neo", label: "Conceito Neo" },
    { key: "origin", label: "Conceito Origin" },
  ];

  let content: JSX.Element;

  if (view === "primeiraConexao") {
    content = <HomeScreenStory showWelcome={true} accounts={[]} />;
  } else if (view === "comContas") {
    content = <HomeScreenStory showWelcome={false} accounts={mockAccounts} />;
  } else if (view === "wallet") {
    content = <HomeConceptWalletStory />;
  } else if (view === "neo") {
    content = <HomeConceptNeoStory />;
  } else {
    content = <HomeConceptOriginStory />;
  }

  return (
    <div className="min-h-screen bg-slate-100">
      <div className="sticky top-0 z-50 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-2 px-4 py-3">
          <p className="mr-2 text-sm font-medium text-slate-600">
            Prototipo Home:
          </p>
          {viewOptions.map(option => (
            <button
              key={option.key}
              onClick={() => setView(option.key)}
              className={`rounded-full px-3 py-1.5 text-sm transition ${
                view === option.key
                  ? "bg-primary text-white"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      {content}
    </div>
  );
}

const meta = {
  title: "Screens/Home",
  component: HomeScreenStory,
  tags: ["autodocs"],
  args: {
    showWelcome: false,
    accounts: [],
  },
  parameters: {
    layout: "fullscreen",
  },
} satisfies Meta<typeof HomeScreenStory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ComContas: Story = {
  args: {
    showWelcome: false,
    accounts: mockAccounts,
  },
};

export const PrimeiraConexao: Story = {
  args: {
    showWelcome: true,
    accounts: [],
  },
};

export const ConceitoWallet: Story = {
  render: () => <HomeConceptWalletStory />,
};

export const PrototipoHome: Story = {
  render: () => <HomePrototypeStory />,
};
