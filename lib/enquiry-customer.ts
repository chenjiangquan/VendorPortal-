type Customer = { id: string; tags: string[] };
type GraphQL = <T>(query: string, variables: Record<string, unknown>) => Promise<T>;
const tag = "Factory Enquiry";

export async function syncBuyerCustomer(email: string, event: "login" | "enquiry", graphql: GraphQL) {
  const find = async () => (await graphql<{ customerByIdentifier: Customer | null }>(
    "query EnquiryCustomer($email: String!) { customerByIdentifier(identifier: {emailAddress: $email}) { id tags } }",
    { email }
  )).customerByIdentifier;
  let customer = await find();
  if (!customer) {
    const { customerCreate } = await graphql<{ customerCreate: { customer: { id: string } | null; userErrors: unknown[] } }>(
      "mutation CreateEnquiryCustomer($input: CustomerInput!) { customerCreate(input: $input) { customer { id } userErrors { field } } }",
      { input: event === "enquiry" ? { email, tags: [tag] } : { email } }
    );
    if (customerCreate.customer && !customerCreate.userErrors.length) return;
    // A concurrent login, enquiry or checkout may have created this email.
    customer = await find();
    if (!customer) throw new Error("Shopify could not create buyer customer");
  }
  if (event === "login" || customer.tags.includes(tag)) return;
  const { tagsAdd } = await graphql<{ tagsAdd: { node: { id: string } | null; userErrors: unknown[] } }>(
    "mutation TagEnquiryCustomer($id: ID!, $tags: [String!]!) { tagsAdd(id: $id, tags: $tags) { node { id } userErrors { field } } }",
    { id: customer.id, tags: [tag] }
  );
  if (!tagsAdd.node || tagsAdd.userErrors.length) throw new Error("Shopify could not tag enquiry customer");
}
