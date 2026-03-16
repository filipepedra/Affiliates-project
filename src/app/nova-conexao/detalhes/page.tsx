"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Layout } from "@/components/layout";
import { Database, BarChart3, Clock, Bell, Wallet } from "lucide-react";
import Image from "next/image";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useBankSelection } from "@/contexts/BankSelectionContext";
import { useBankConnection } from "@/hooks/use-bank-connection";
import { toast } from "sonner";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useConsents } from "@/hooks/use-consents";

function DadosPage() {
  const { user } = useCurrentUser();
  const { selectedBank } = useBankSelection();
  const { connectBank, isConnecting } = useBankConnection();
  const [connectionDuration, setConnectionDuration] = useState("indeterminado");
  const { approvedConsents, syncConsentsAsync } = useConsents();
  const [isProcessing, setIsProcessing] = useState(false);

  const handleContinue = async () => {
    if (!selectedBank) {
      toast.error("Banco não selecionado");
      return;
    }

    if (!user?.cpfNumbers) {
      toast.error("CPF do usuário não encontrado");
      return;
    }

    setIsProcessing(true);
    try {
      // Sincronizar consentimentos antes do check
      await syncConsentsAsync(user.cpfNumbers);

      // Verificar se já existe consentimento AUTORIZADO para este banco
      const hasExistingConsent = approvedConsents?.some(
        consent => consent.brandId === selectedBank.value
      );

      if (hasExistingConsent) {
        toast.error("Você já tem conexão com o banco escolhido");
        setIsProcessing(false);
        return;
      }

      // Definir permissões padrão baseadas na documentação da API
      const permissions = [
        "ACCOUNTS_READ",
        "ACCOUNTS_OVERDRAFT_LIMITS_READ",
        "ACCOUNTS_BALANCES_READ",
        "ACCOUNTS_TRANSACTIONS_READ",
        "CREDIT_CARDS_ACCOUNTS_BILLS_READ",
        "CREDIT_CARDS_ACCOUNTS_BILLS_TRANSACTIONS_READ",
        "CREDIT_CARDS_ACCOUNTS_LIMITS_READ",
        "CREDIT_CARDS_ACCOUNTS_READ",
        "CREDIT_CARDS_ACCOUNTS_TRANSACTIONS_READ",
        "CUSTOMERS_PERSONAL_ADITTIONALINFO_READ",
        "CUSTOMERS_PERSONAL_IDENTIFICATIONS_READ",
        "RESOURCES_READ",
      ];

      // Calcular expirationDateTime baseado na seleção
      let expirationDateTime: string | null = null;
      if (connectionDuration === "12-meses") {
        const expirationDate = new Date();
        expirationDate.setFullYear(expirationDate.getFullYear() + 1);
        expirationDate.setMilliseconds(0); // Remove milissegundos para compatibilidade com a API
        expirationDateTime = expirationDate
          .toISOString()
          .replace(/\.\d{3}Z$/, "Z");
      }

      connectBank({
        cpf: user.cpfNumbers,
        institution: selectedBank,
        permissions,
        expirationDateTime,
      });
    } catch (error) {
      console.error("Error syncing consents:", error);
      toast.error("Erro ao sincronizar consentimentos. Tente novamente.");
      setIsProcessing(false);
    }
  };
  return (
    <Layout showTellerButton={false}>
      <div className="mx-auto w-full max-w-[400px]">
        <Card className="shadow-none border-0 md:shadow-lg md:border w-full">
          <CardHeader className="text-center pt-4 sm:pt-16 px-0 lg:px-6">
            <div className="flex justify-center mb-6">
              <div className="w-16 h-16 bg-gradient-to-br from-primary via-primary/90 to-primary/70 rounded-xl flex items-center justify-center shadow-lg">
                <Database className="w-8 h-8 text-white drop-shadow-sm" />
              </div>
            </div>
            <CardTitle className="text-2xl font-bold pb-6">
              Detalhes da conexão
            </CardTitle>
          </CardHeader>

          <CardContent className="space-y-10 px-0 lg:px-6">
            {/* Banco selecionado */}
            {selectedBank && (
              <div className="flex items-center p-3 bg-muted rounded-lg">
                {selectedBank.logo && (
                  <Image
                    src={selectedBank.logo}
                    alt="Logo do banco"
                    width={24}
                    height={24}
                    className="w-6 h-6 mr-3 rounded-sm"
                    onError={e => {
                      e.currentTarget.style.display = "none";
                    }}
                  />
                )}
                <span className="font-medium">{selectedBank.label}</span>
              </div>
            )}

            {/* Títular */}
            <div className="space-y-3">
              <h3 className="font-semibold text-sm">Titular</h3>
              <div className="space-y-2">
                <div className="text-sm">{user?.name || "Carregando..."}</div>
                <div className="text-sm">{user?.cpf || "Carregando..."}</div>
              </div>
            </div>

            {/* Objetivo da conexão */}
            <div className="space-y-3">
              <h3 className="font-semibold text-sm">Objetivo da conexão</h3>
              <div className="space-y-2">
                <div className="flex items-center space-x-2 text-sm">
                  <Wallet className="w-4 h-4 text-muted-foreground" />
                  <span>Centralizar saldos e transações</span>
                </div>
                <div className="flex items-center space-x-2 text-sm">
                  <BarChart3 className="w-4 h-4 text-muted-foreground" />
                  <span>Ferramentas de controle financeiro</span>
                </div>
                <div className="flex items-center space-x-2 text-sm">
                  <Bell className="w-4 h-4 text-muted-foreground" />
                  <span>Avisos e notificações personalizadas</span>
                </div>
              </div>
            </div>

            {/* Tempo de conexão */}
            <div className="space-y-3">
              <h3 className="font-semibold text-sm">Tempo de conexão</h3>
              <Select
                value={connectionDuration}
                onValueChange={setConnectionDuration}
              >
                <SelectTrigger className="w-full">
                  <div className="flex items-center space-x-2">
                    <Clock className="w-4 h-4 text-muted-foreground" />
                    <SelectValue />
                  </div>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="indeterminado">Indeterminado</SelectItem>
                  <SelectItem value="12-meses">12 meses</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Dados conectados */}
            <div className="space-y-3">
              <h3 className="font-semibold text-sm">Dados conectados</h3>
              <Accordion type="single" collapsible className="w-full border-0">
                <AccordionItem value="dados-cadastrais" className="border-0">
                  <AccordionTrigger className="text-left py-2">
                    <span className="text-sm font-normal text-foreground">
                      Dados Cadastrais
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="space-y-4">
                    <div>
                      <h4 className="font-medium text-sm mb-2 mt-2">
                        Dados cadastrais
                      </h4>
                      <p className="text-sm text-muted-foreground">
                        Nome completo e nome social, endereço completo, CPF,
                        passaporte, telefone, e-mail, documento de
                        identificação, filiação, data de nascimento, estado
                        civil, sexo, nacionalidade, residência brasileira,
                        documento estrangeiro.
                      </p>
                    </div>
                    <div>
                      <h4 className="font-medium text-sm mb-2">
                        Informações complementares
                      </h4>
                      <p className="text-sm text-muted-foreground">
                        Renda, profissão, patrimônio, informações de cônjuge,
                        produtos contratados, representantes.
                      </p>
                    </div>
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem value="dados-conta" className="border-0">
                  <AccordionTrigger className="text-left py-2">
                    <span className="text-sm font-normal text-foreground">
                      Dados da Conta
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="space-y-4">
                    <div>
                      <h4 className="font-medium text-sm mb-2 mt-2">Saldos</h4>
                      <p className="text-sm text-muted-foreground">
                        Informações da conta, saldo disponível, saldo bloqueado,
                        outros saldos.
                      </p>
                    </div>
                    <div>
                      <h4 className="font-medium text-sm mb-2">Limites</h4>
                      <p className="text-sm text-muted-foreground">
                        Informações da conta, limite utilizado, limite
                        contratado de cheque especial.
                      </p>
                    </div>
                    <div>
                      <h4 className="font-medium text-sm mb-2">Extratos</h4>
                      <p className="text-sm text-muted-foreground">
                        Informações da conta, detalhes da transação.
                      </p>
                    </div>
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem value="dados-cartao" className="border-0">
                  <AccordionTrigger className="text-left py-2">
                    <span className="text-sm font-normal text-foreground">
                      Dados de Cartão de Crédito
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="space-y-4">
                    <div>
                      <h4 className="font-medium text-sm mb-2 mt-2">Limites</h4>
                      <p className="text-sm text-muted-foreground">
                        Informações do cartão, informações sobre o limite do
                        cartão, limite total, limite utilizado, limite
                        disponível, limite por tipo de crédito.
                      </p>
                    </div>
                    <div>
                      <h4 className="font-medium text-sm mb-2">Transações</h4>
                      <p className="text-sm text-muted-foreground">
                        Informações do cartão, identificação de transação, valor
                        da transação, datas, identificação do estabelecimento.
                      </p>
                    </div>
                    <div>
                      <h4 className="font-medium text-sm mb-2">Faturas</h4>
                      <p className="text-sm text-muted-foreground">
                        Informações do cartão, bandeira do cartão, informações
                        da fatura, encargos e formas de pagamento.
                      </p>
                    </div>
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem value="dados-credito" className="border-0">
                  <AccordionTrigger className="text-left py-2">
                    <span className="text-sm font-normal text-foreground">
                      Dados de Operação de Crédito
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="space-y-4">
                    <div>
                      <h4 className="font-medium text-sm mb-2 mt-2">
                        Contratos de crédito
                      </h4>
                      <p className="text-sm text-muted-foreground">
                        Dados do contrato, data da contratação, data do
                        recebimento do crédito, valor do crédito, data de
                        vencimento, datas de pagamento das parcelas, período
                        recorrente dos pagamentos, datas de vencimento de cada
                        parcela, data de vencimento da primeira parcela, saldo
                        devedor, prazo total, prazo remanescente, quantidade de
                        prestações, prestações, taxas de juros, Custo Efetivo
                        Total, sistema de amortização, tarifas, sigla
                        identificadora da tarifa, valor da tarifa, moeda, data
                        da cobrança de tarifa, encargos, garantias, número do
                        documento da instituição consignante.
                      </p>
                    </div>
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            </div>

            {/* Termos e condições */}
            <div className="space-y-3">
              <h3 className="font-semibold text-sm">Termos e condições</h3>
              <div className="space-y-2">
                <div className="flex items-center space-x-3 text-sm">
                  <span>
                    Confira os{" "}
                    <Dialog>
                      <DialogTrigger asChild>
                        <button className="text-primary hover:underline font-medium">
                          termos e condições
                        </button>
                      </DialogTrigger>
                      <DialogContent className="max-w-4xl max-h-[80vh] overflow-y-auto">
                        <DialogHeader>
                          <DialogTitle>Termos e condições</DialogTitle>
                        </DialogHeader>
                        <div className="space-y-4 text-sm">
                          <p>
                            A Celcoin Instituição de Pagamento S.A.
                            (&quot;Celcoin&quot;) é uma participante do Open
                            Finance, ecossistema criado pelo Banco Central do
                            Brasil (&quot;BCB&quot;) para permitir que clientes
                            das instituições participantes
                            (&quot;Clientes&quot;) possam compartilhar os seus
                            dados cadastrais e transacionais entre tais
                            instituições.
                          </p>

                          <p>
                            Nestes Termos e Condições para Compartilhamento de
                            Dados via Open Finance (&quot;Termos e
                            Condições&quot;), o Cliente tem acesso detalhado às
                            condições de compartilhamento e utilização dos dados
                            pela Celcoin.
                          </p>

                          <p>
                            Dessa forma, caso o Cliente pretenda realizar o
                            compartilhamento de seus dados, o Cliente deverá ler
                            cuidadosamente estes Termos e Condições e, se
                            concordar com as suas disposições, finalizar as
                            demais etapas de concessão do consentimento, para
                            proceder com o compartilhamento de dados.
                          </p>

                          <h3 className="font-semibold text-base mt-6">
                            Cláusula 1 - Consentimento para compartilhamento dos
                            dados
                          </h3>

                          <p>
                            <strong>1.1.</strong> Com o intuito de permitir que
                            a Celcoin tenha acesso aos seus dados a partir do
                            Open Finance, ao conceder seu consentimento, o
                            Cliente autoriza que a Celcoin solicite à
                            instituição que detém os dados do Cliente
                            (&quot;Instituição Transmissora&quot;), os dados
                            relativos a produtos e serviços contratados pelo
                            Cliente junto à Instituição Transmissora
                            (&quot;Dados do Cliente&quot;).
                          </p>

                          <p>
                            <strong>1.2.</strong> A Celcoin poderá solicitar os
                            seguintes Dados do Cliente à Instituição
                            Transmissora:
                          </p>

                          <p>
                            (i) dados cadastrais do cliente, incluindo, mas sem
                            se limitar, (a) nome/razão social do Cliente; (b)
                            endereço do domicílio, da residência ou da sede do
                            Cliente; (c) número de inscrição no Cadastro das
                            Pessoas Físicas (&quot;CPF&quot;) ou no Cadastro
                            Nacional das Pessoas Jurídicas (&quot;CNPJ&quot;);
                            (d) canais de contato; e (e) dados sobre a
                            capacidade econômica do Cliente;
                          </p>

                          <p>
                            (ii) dados transacionais do Cliente, abrangendo
                            dados de operações contratadas junto à Instituição
                            Transmissora, relativas a (a) contas de depósito à
                            vista; (b) contas de depósito de poupança; (c)
                            contas de pagamento pré-pagas; (d) contas de
                            pagamento pós-pagas; (e) operações de crédito; (f)
                            conta de registro e controle de que trata a
                            Resolução nº 3.402, de 6 de setembro de 2006; (g)
                            operações de câmbio; (h) serviços de credenciamento
                            em arranjos de pagamento; (i) contas de depósito a
                            prazo e outros produtos com natureza de
                            investimento; (j) seguros; e (k) previdência
                            complementar aberta.
                          </p>

                          <p>
                            <strong>1.3.</strong> Ao consentir com o
                            compartilhamento dos Dados do Cliente obtidos por
                            meio do Open Finance junto à Celcoin, o Cliente
                            declara estar ciente de que referido
                            compartilhamento não consiste violação de seu sigilo
                            bancário, conforme disposto no artigo 1º, §3º, V, da
                            Lei Complementar nº 105, de 10 de janeiro de 2001
                            (&quot;LC nº 105/2021&quot;).
                          </p>

                          <h3 className="font-semibold text-base mt-6">
                            Cláusula 2 - Finalidades do compartilhamento
                          </h3>

                          <p>
                            <strong>2.1.</strong> Os Dados do Cliente
                            compartilhados com a Celcoin, incluindo os dados
                            pessoais do Cliente, serão tratados pela Celcoin
                            para a conclusão das seguintes finalidades de:
                          </p>

                          <p>
                            (i) análise do perfil do Cliente para acesso a
                            produtos e serviços da Celcoin;
                          </p>

                          <p>
                            (ii) oferecimento de produtos e serviços do
                            portfólio Celcoin adequados ao perfil do Cliente;
                          </p>

                          <p>
                            (iii) conferência dos dados do Cliente, realização
                            de procedimentos antifraude e outros procedimentos
                            de controle; e
                          </p>

                          <p>
                            (iv) realização de procedimentos preliminares à
                            contratação de produtos e serviços.
                          </p>

                          <p>
                            <strong>2.2.</strong> Na hipótese em que seja
                            necessário empregar os Dados do Cliente para outra
                            finalidade diferente não listada acima, a Celcoin
                            notificará o Cliente para que o Cliente lhe conceda
                            um novo consentimento.
                          </p>

                          <h3 className="font-semibold text-base mt-6">
                            Cláusula 3 - Tratamento dos Dados do Cliente
                          </h3>

                          <p>
                            <strong>3.1.</strong> O tratamento dos Dados do
                            Cliente terá como principal base legal a execução de
                            contrato ou de procedimentos preliminares
                            relacionados aos produtos e serviços a serem
                            oferecidos ao Cliente.
                          </p>

                          <p>
                            <strong>3.2.</strong> Adicionalmente, os Dados dos
                            Cliente poderão ser tratados (a) com base no
                            consentimento concedido pelo Cliente; (b) para o
                            cumprimento de obrigações legais ou regulatórias da
                            Celcoin; e (c) para o para o exercício regular de
                            direitos em processo judicial, administrativo ou
                            arbitral.
                          </p>

                          <h3 className="font-semibold text-base mt-6">
                            Cláusula 4 - Direitos do Cliente
                          </h3>

                          <p>
                            <strong>4.1.</strong> Em relação aos dados pessoais
                            do Cliente, o Cliente terá o direitos de (a)
                            confirmação da existência de tratamento; (b) acesso
                            aos dados; (c) correção de dados incompletos,
                            inexatos ou desatualizados; (d) anonimização,
                            bloqueio ou eliminação de dados desnecessários,
                            excessivos ou tratados em desconformidade com o
                            disposto na legislação pertinente; (e) portabilidade
                            dos dados nos casos em que for possível; (f)
                            eliminação dos dados pessoais tratados com o
                            consentimento, exceto nas hipóteses previstas na
                            legislação pertinente, em razão da revogação do
                            consentimento; (g) informação das entidades públicas
                            e privadas com as quais fora realizado o uso
                            compartilhado de dados; (h) informação sobre a
                            possibilidade de não fornecer consentimento e sobre
                            as consequências da negativa; e (i) a revisão de
                            decisões individuais automatizadas.
                          </p>

                          <p>
                            <strong>4.2.</strong> Você poderá exercer os seus
                            direitos relativos ao tratamento de seus dados
                            mediante requisição direta à Celcoin, por meio do
                            canal de e-mail: dpo@celcoin.com.br.
                          </p>

                          <p>
                            <strong>4.3.</strong> Você poderá, enquanto titular
                            de dados pessoais, apresentar uma reclamação junto à
                            Autoridade Nacional de Proteção de Dados,
                            especialmente quando não obtiver satisfação no
                            exercício de seus direitos.
                          </p>

                          <p>
                            <strong>4.4.</strong> O Cliente também poderá
                            revogar o consentimento de compartilhamento dos
                            dados a qualquer tempo, sendo necessário encaminhar
                            solicitação de revogação à Celcoin por meio do
                            aplicativo disponibilizado ao Cliente.
                          </p>

                          <h3 className="font-semibold text-base mt-6">
                            Cláusula 5 - Manutenção dos Dados do Cliente
                          </h3>

                          <p>
                            <strong>5.1.</strong> Os Dados do Cliente serão
                            mantidos pela Celcoin enquanto o Cliente não revogar
                            o seu consentimento concedido no âmbito do Open
                            Finance.
                          </p>

                          <p>
                            <strong>5.2.</strong> Caso o Cliente revogue o seu
                            consentimento concedido no âmbito do Open Finance
                            seus dados serão mantidos bloqueados durante os
                            prazos legalmente estabelecidos para atender às
                            possíveis responsabilidades decorrentes do
                            tratamento dos mesmos e, posteriormente, serão
                            excluídos.
                          </p>

                          <p>
                            <strong>5.3.</strong> Em decorrência do disposto
                            nesta Cláusula 5, a Celcoin se reserva o direito de
                            acessar, ler, preservar e divulgar quaisquer dados
                            necessários para: (a) cumprir uma obrigação legal ou
                            uma ordem judicial emanada de autoridades
                            competentes; (b) fazer cumprir e aplicar termos e
                            outros acordos firmados com o cliente, caso
                            aplicável; (c) proteger os direitos, propriedade e
                            segurança da Celcoin e seus respectivos
                            representantes, prestadores de serviços,
                            colaboradores e usuários.
                          </p>
                        </div>
                      </DialogContent>
                    </Dialog>
                  </span>
                </div>
              </div>
            </div>

            <Button
              className="w-full mt-12"
              size="lg"
              onClick={handleContinue}
              disabled={isConnecting || isProcessing}
            >
              {isProcessing ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Processando...
                </>
              ) : isConnecting ? (
                <Loader2 className="h-4 w-4 animate-spin text-white" />
              ) : (
                "Continuar"
              )}
            </Button>
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}

export default DadosPage;
