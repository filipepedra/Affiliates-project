"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { withAuth } from "@/hoc/withAuth";
import { Layout } from "@/components/layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import Image from "next/image";

function NovaConexaoPage() {
  const router = useRouter();
  const [isTermsAccepted, setIsTermsAccepted] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const handleConnectBank = () => {
    if (!isTermsAccepted) {
      toast.error(
        "Você precisa aceitar os termos para dar continuidade a sua conexão"
      );
      return;
    }

    // Redirecionar para a página de escolher banco
    router.push("/nova-conexao/escolher-banco");
  };

  return (
    <Layout showTellerButton={false}>
      <div className="mx-auto max-w-[400px]">
        <Card className="shadow-none border-0 md:shadow-lg md:border">
          <CardHeader className="text-center pt-8">
            <div className="flex justify-center mb-8">
              <div className="w-48 h-16 flex items-center justify-center">
                <Image
                  src="/open-finance/marca_open_finance.svg"
                  alt="Open Finance"
                  width={192}
                  height={64}
                  className="w-full h-full object-contain"
                />
              </div>
            </div>
            <CardTitle className="text-2xl font-bold pb-3">
              Nova conexão
            </CardTitle>
            <p className="text-muted-foreground mt-2">
              A conexão será feita com a segurança do{" "}
              <a
                href="https://openfinancebrasil.org.br/conheca-o-open-finance/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:underline font-medium"
              >
                Open Finance
              </a>
              , protocolo do Banco Central do Brasil
            </p>
          </CardHeader>

          <CardContent className="space-y-6">
            <div className="flex items-center justify-center space-x-3 mb-9">
              <Checkbox
                id="terms"
                checked={isTermsAccepted}
                onCheckedChange={checked =>
                  setIsTermsAccepted(checked as boolean)
                }
              />
              <div className="text-center">
                <label
                  htmlFor="terms"
                  className="text-sm text-muted-foreground cursor-pointer"
                >
                  Aceito os{" "}
                  <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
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
                          A Celcoin Instituição de Pagamento S.A. ("Celcoin") é
                          uma participante do Open Finance, ecossistema criado
                          pelo Banco Central do Brasil ("BCB") para permitir que
                          clientes das instituições participantes ("Clientes")
                          possam compartilhar os seus dados cadastrais e
                          transacionais entre tais instituições.
                        </p>

                        <p>
                          Nestes Termos e Condições para Compartilhamento de
                          Dados via Open Finance ("Termos e Condições"), o
                          Cliente tem acesso detalhado às condições de
                          compartilhamento e utilização dos dados pela Celcoin.
                        </p>

                        <p>
                          Dessa forma, caso o Cliente pretenda realizar o
                          compartilhamento de seus dados, o Cliente deverá ler
                          cuidadosamente estes Termos e Condições e, se
                          concordar com as suas disposições, finalizar as demais
                          etapas de concessão do consentimento, para proceder
                          com o compartilhamento de dados.
                        </p>

                        <h3 className="font-semibold text-base mt-6">
                          Cláusula 1 - Consentimento para compartilhamento dos
                          dados
                        </h3>

                        <p>
                          <strong>1.1.</strong> Com o intuito de permitir que a
                          Celcoin tenha acesso aos seus dados a partir do Open
                          Finance, ao conceder seu consentimento, o Cliente
                          autoriza que a Celcoin solicite à instituição que
                          detém os dados do Cliente ("Instituição
                          Transmissora"), os dados relativos a produtos e
                          serviços contratados pelo Cliente junto à Instituição
                          Transmissora ("Dados do Cliente").
                        </p>

                        <p>
                          <strong>1.2.</strong> A Celcoin poderá solicitar os
                          seguintes Dados do Cliente à Instituição Transmissora:
                        </p>

                        <p>
                          (i) dados cadastrais do cliente, incluindo, mas sem se
                          limitar, (a) nome/razão social do Cliente; (b)
                          endereço do domicílio, da residência ou da sede do
                          Cliente; (c) número de inscrição no Cadastro das
                          Pessoas Físicas ("CPF") ou no Cadastro Nacional das
                          Pessoas Jurídicas ("CNPJ"); (d) canais de contato; e
                          (e) dados sobre a capacidade econômica do Cliente;
                        </p>

                        <p>
                          (ii) dados transacionais do Cliente, abrangendo dados
                          de operações contratadas junto à Instituição
                          Transmissora, relativas a (a) contas de depósito à
                          vista; (b) contas de depósito de poupança; (c) contas
                          de pagamento pré-pagas; (d) contas de pagamento
                          pós-pagas; (e) operações de crédito; (f) conta de
                          registro e controle de que trata a Resolução nº 3.402,
                          de 6 de setembro de 2006; (g) operações de câmbio; (h)
                          serviços de credenciamento em arranjos de pagamento;
                          (i) contas de depósito a prazo e outros produtos com
                          natureza de investimento; (j) seguros; e (k)
                          previdência complementar aberta.
                        </p>

                        <p>
                          <strong>1.3.</strong> Ao consentir com o
                          compartilhamento dos Dados do Cliente obtidos por meio
                          do Open Finance junto à Celcoin, o Cliente declara
                          estar ciente de que referido compartilhamento não
                          consiste violação de seu sigilo bancário, conforme
                          disposto no artigo 1º, §3º, V, da Lei Complementar nº
                          105, de 10 de janeiro de 2001 ("LC nº 105/2021").
                        </p>

                        <h3 className="font-semibold text-base mt-6">
                          Cláusula 2 - Finalidades do compartilhamento
                        </h3>

                        <p>
                          <strong>2.1.</strong> Os Dados do Cliente
                          compartilhados com a Celcoin, incluindo os dados
                          pessoais do Cliente, serão tratados pela Celcoin para
                          a conclusão das seguintes finalidades de:
                        </p>

                        <p>
                          (i) análise do perfil do Cliente para acesso a
                          produtos e serviços da Celcoin;
                        </p>

                        <p>
                          (ii) oferecimento de produtos e serviços do portfólio
                          Celcoin adequados ao perfil do Cliente;
                        </p>

                        <p>
                          (iii) conferência dos dados do Cliente, realização de
                          procedimentos antifraude e outros procedimentos de
                          controle; e
                        </p>

                        <p>
                          (iv) realização de procedimentos preliminares à
                          contratação de produtos e serviços.
                        </p>

                        <p>
                          <strong>2.2.</strong> Na hipótese em que seja
                          necessário empregar os Dados do Cliente para outra
                          finalidade diferente não listada acima, a Celcoin
                          notificará o Cliente para que o Cliente lhe conceda um
                          novo consentimento.
                        </p>

                        <h3 className="font-semibold text-base mt-6">
                          Cláusula 3 - Tratamento dos Dados do Cliente
                        </h3>

                        <p>
                          <strong>3.1.</strong> O tratamento dos Dados do
                          Cliente terá como principal base legal a execução de
                          contrato ou de procedimentos preliminares relacionados
                          aos produtos e serviços a serem oferecidos ao Cliente.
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
                          <strong>4.1.</strong> Em relação aos dados pessoais do
                          Cliente, o Cliente terá o direitos de (a) confirmação
                          da existência de tratamento; (b) acesso aos dados; (c)
                          correção de dados incompletos, inexatos ou
                          desatualizados; (d) anonimização, bloqueio ou
                          eliminação de dados desnecessários, excessivos ou
                          tratados em desconformidade com o disposto na
                          legislação pertinente; (e) portabilidade dos dados nos
                          casos em que for possível; (f) eliminação dos dados
                          pessoais tratados com o consentimento, exceto nas
                          hipóteses previstas na legislação pertinente, em razão
                          da revogação do consentimento; (g) informação das
                          entidades públicas e privadas com as quais fora
                          realizado o uso compartilhado de dados; (h) informação
                          sobre a possibilidade de não fornecer consentimento e
                          sobre as consequências da negativa; e (i) a revisão de
                          decisões individuais automatizadas.
                        </p>

                        <p>
                          <strong>4.2.</strong> Você poderá exercer os seus
                          direitos relativos ao tratamento de seus dados
                          mediante requisição direta à Celcoin, por meio do
                          canal de e-mail: dpo@celcoin.com.br.
                        </p>

                        <p>
                          <strong>4.3.</strong> Você poderá, enquanto titular de
                          dados pessoais, apresentar uma reclamação junto à
                          Autoridade Nacional de Proteção de Dados,
                          especialmente quando não obtiver satisfação no
                          exercício de seus direitos.
                        </p>

                        <p>
                          <strong>4.4.</strong> O Cliente também poderá revogar
                          o consentimento de compartilhamento dos dados a
                          qualquer tempo, sendo necessário encaminhar
                          solicitação de revogação à Celcoin por meio do
                          aplicativo disponibilizado ao Cliente.
                        </p>

                        <h3 className="font-semibold text-base mt-6">
                          Cláusula 5 - Manutenção dos Dados do Cliente
                        </h3>

                        <p>
                          <strong>5.1.</strong> Os Dados do Cliente serão
                          mantidos pela Celcoin enquanto o Cliente não revogar o
                          seu consentimento concedido no âmbito do Open Finance.
                        </p>

                        <p>
                          <strong>5.2.</strong> Caso o Cliente revogue o seu
                          consentimento concedido no âmbito do Open Finance seus
                          dados serão mantidos bloqueados durante os prazos
                          legalmente estabelecidos para atender às possíveis
                          responsabilidades decorrentes do tratamento dos mesmos
                          e, posteriormente, serão excluídos.
                        </p>

                        <p>
                          <strong>5.3.</strong> Em decorrência do disposto nesta
                          Cláusula 5, a Celcoin se reserva o direito de acessar,
                          ler, preservar e divulgar quaisquer dados necessários
                          para: (a) cumprir uma obrigação legal ou uma ordem
                          judicial emanada de autoridades competentes; (b) fazer
                          cumprir e aplicar termos e outros acordos firmados com
                          o cliente, caso aplicável; (c) proteger os direitos,
                          propriedade e segurança da Celcoin e seus respectivos
                          representantes, prestadores de serviços, colaboradores
                          e usuários.
                        </p>
                      </div>
                    </DialogContent>
                  </Dialog>{" "}
                </label>
              </div>
            </div>

            <Button
              onClick={handleConnectBank}
              className="w-full mt-12"
              size="lg"
            >
              Conectar banco
            </Button>
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}

export default withAuth(NovaConexaoPage);
