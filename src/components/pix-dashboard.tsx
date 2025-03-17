"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ArrowRight,
  QrCode,
  Copy,
  User,
  AtSign,
  Phone,
  MapPin,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const banks = [
  { id: "1", name: "Banco do Brasil", account: "Conta Corrente ****1234" },
  { id: "2", name: "Nubank", account: "Conta Digital ****5678" },
  { id: "3", name: "Itaú", account: "Conta Poupança ****9012" },
];

const pixKeys = [
  { type: "CPF", value: "123.456.789-00", bank: "Banco do Brasil" },
  { type: "Email", value: "joao.silva@email.com", bank: "Nubank" },
  { type: "Telefone", value: "+55 (11) 98765-4321", bank: "Itaú" },
];

export function PixDashboard() {
  const { toast } = useToast();
  const [amount, setAmount] = useState("");
  const [selectedBank, setSelectedBank] = useState("");
  const [pixKeyType, setPixKeyType] = useState("");
  const [pixKeyValue, setPixKeyValue] = useState("");
  const [description, setDescription] = useState("");

  const handleSendPix = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    toast({
      title: "PIX enviado com sucesso!",
      description: `R$ ${amount} enviado para ${pixKeyValue}`,
    });
    setAmount("");
    setPixKeyValue("");
    setDescription("");
  };

  const handleCopyPixKey = (key: { type: string; value: string }) => {
    navigator.clipboard.writeText(key.value);
    toast({
      title: "Chave PIX copiada!",
      description: `${key.type}: ${key.value}`,
    });
  };

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">PIX</h1>
      <p className="text-muted-foreground">
        Envie e receba pagamentos instantâneos em qualquer momento do dia
      </p>

      <Tabs defaultValue="send">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="send">Enviar PIX</TabsTrigger>
          <TabsTrigger value="receive">Receber PIX</TabsTrigger>
          <TabsTrigger value="history">Histórico</TabsTrigger>
        </TabsList>

        <TabsContent value="send">
          <Card>
            <CardHeader>
              <CardTitle>Enviar PIX</CardTitle>
              <CardDescription>
                Envie dinheiro instantaneamente para qualquer pessoa ou empresa
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSendPix} className="space-y-6">
                <div className="space-y-4">
                  <div className="grid gap-2">
                    <Label htmlFor="amount">Valor</Label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-muted-foreground">
                        R$
                      </span>
                      <Input
                        id="amount"
                        type="number"
                        placeholder="0,00"
                        className="pl-9"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        required
                      />
                    </div>
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="bank">Banco de origem</Label>
                    <Select
                      value={selectedBank}
                      onValueChange={setSelectedBank}
                      required
                    >
                      <SelectTrigger id="bank">
                        <SelectValue placeholder="Selecione uma conta" />
                      </SelectTrigger>
                      <SelectContent>
                        {banks.map((bank) => (
                          <SelectItem key={bank.id} value={bank.id}>
                            {bank.name} - {bank.account}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-4">
                    <Label>Tipo de chave PIX</Label>
                    <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                      <div
                        className={`flex cursor-pointer flex-col items-center justify-center rounded-md border-2 p-4 hover:border-primary ${pixKeyType === "cpf" ? "border-primary" : ""}`}
                        onClick={() => setPixKeyType("cpf")}
                      >
                        <User className="mb-2 h-6 w-6" />
                        <span className="text-sm">CPF</span>
                      </div>
                      <div
                        className={`flex cursor-pointer flex-col items-center justify-center rounded-md border-2 p-4 hover:border-primary ${pixKeyType === "email" ? "border-primary" : ""}`}
                        onClick={() => setPixKeyType("email")}
                      >
                        <AtSign className="mb-2 h-6 w-6" />
                        <span className="text-sm">Email</span>
                      </div>
                      <div
                        className={`flex cursor-pointer flex-col items-center justify-center rounded-md border-2 p-4 hover:border-primary ${pixKeyType === "phone" ? "border-primary" : ""}`}
                        onClick={() => setPixKeyType("phone")}
                      >
                        <Phone className="mb-2 h-6 w-6" />
                        <span className="text-sm">Telefone</span>
                      </div>
                      <div
                        className={`flex cursor-pointer flex-col items-center justify-center rounded-md border-2 p-4 hover:border-primary ${pixKeyType === "random" ? "border-primary" : ""}`}
                        onClick={() => setPixKeyType("random")}
                      >
                        <MapPin className="mb-2 h-6 w-6" />
                        <span className="text-sm">Aleatória</span>
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="pixKey">Chave PIX</Label>
                    <Input
                      id="pixKey"
                      placeholder={
                        pixKeyType === "cpf"
                          ? "123.456.789-00"
                          : pixKeyType === "email"
                            ? "exemplo@email.com"
                            : pixKeyType === "phone"
                              ? "(11) 98765-4321"
                              : "Chave aleatória"
                      }
                      value={pixKeyValue}
                      onChange={(e) => setPixKeyValue(e.target.value)}
                      required
                    />
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="description">Descrição (opcional)</Label>
                    <Input
                      id="description"
                      placeholder="Ex: Pagamento do aluguel"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </div>
                </div>

                <Button type="submit" className="w-full">
                  Enviar PIX <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="receive">
          <Card>
            <CardHeader>
              <CardTitle>Receber PIX</CardTitle>
              <CardDescription>
                Compartilhe suas chaves PIX ou gere um QR Code
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <h3 className="mb-4 text-lg font-medium">Suas chaves PIX</h3>
                  <div className="space-y-4">
                    {pixKeys.map((key, index) => (
                      <div
                        key={index}
                        className="flex items-center justify-between rounded-lg border p-4"
                      >
                        <div>
                          <div className="flex items-center">
                            {key.type === "CPF" && (
                              <User className="mr-2 h-4 w-4" />
                            )}
                            {key.type === "Email" && (
                              <AtSign className="mr-2 h-4 w-4" />
                            )}
                            {key.type === "Telefone" && (
                              <Phone className="mr-2 h-4 w-4" />
                            )}
                            <p className="font-medium">{key.type}</p>
                          </div>
                          <p className="mt-1 text-sm text-muted-foreground">
                            {key.value}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {key.bank}
                          </p>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleCopyPixKey(key)}
                        >
                          <Copy className="h-4 w-4" />
                          <span className="sr-only">Copiar chave</span>
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 className="mb-4 text-lg font-medium">QR Code</h3>
                  <div className="flex flex-col items-center rounded-lg border p-6">
                    <div className="flex h-40 w-40 items-center justify-center rounded-md bg-muted">
                      <QrCode className="h-20 w-20 text-muted-foreground" />
                    </div>
                    <p className="mt-4 text-center text-sm text-muted-foreground">
                      Selecione uma chave PIX e um valor para gerar um QR Code
                    </p>
                    <div className="mt-4 grid w-full gap-4">
                      <div className="grid gap-2">
                        <Label htmlFor="qrAmount">Valor (opcional)</Label>
                        <div className="relative">
                          <span className="absolute left-3 top-2.5 text-muted-foreground">
                            R$
                          </span>
                          <Input
                            id="qrAmount"
                            type="number"
                            placeholder="0,00"
                            className="pl-9"
                          />
                        </div>
                      </div>
                      <div className="grid gap-2">
                        <Label htmlFor="qrKey">Chave PIX</Label>
                        <Select>
                          <SelectTrigger id="qrKey">
                            <SelectValue placeholder="Selecione uma chave" />
                          </SelectTrigger>
                          <SelectContent>
                            {pixKeys.map((key, index) => (
                              <SelectItem key={index} value={key.value}>
                                {key.type}: {key.value}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <Button>Gerar QR Code</Button>
                    </div>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="history">
          <Card>
            <CardHeader>
              <CardTitle>Histórico de PIX</CardTitle>
              <CardDescription>
                Visualize suas transações PIX recentes
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {[...Array(5)].map((_, index) => (
                  <div
                    key={index}
                    className="flex items-center justify-between rounded-lg border p-4"
                  >
                    <div className="flex items-start gap-4">
                      <div
                        className={`rounded-full p-2 ${index % 2 === 0 ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"} dark:bg-opacity-20`}
                      >
                        <ArrowRight
                          className={`h-4 w-4 ${index % 2 === 0 ? "" : "rotate-180"}`}
                        />
                      </div>
                      <div>
                        <p className="font-medium">
                          {index % 2 === 0 ? "Recebido de " : "Enviado para "}
                          {
                            [
                              "Ana Silva",
                              "Carlos Rodrigues",
                              "Empresa XYZ",
                              "Maria Souza",
                              "Pedro Santos",
                            ][index]
                          }
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {new Date(2023, 6, 30 - index).toLocaleDateString(
                            "pt-BR",
                          )}{" "}
                          • {["CPF", "Email", "Telefone"][index % 3]}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p
                        className={`font-medium ${index % 2 === 0 ? "text-green-600" : "text-red-600"}`}
                      >
                        {index % 2 === 0 ? "+" : "-"}R${" "}
                        {(index + 1) * 50 + Math.floor(Math.random() * 50)},00
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {["Banco do Brasil", "Nubank", "Itaú"][index % 3]}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
