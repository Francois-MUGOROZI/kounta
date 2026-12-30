import React, { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "react-native-paper";
import Sheet from "./ui/Sheet";
import { AmountField, DateField, SelectField, TextField } from "./ui/fields";
import { FormActions, useSheetSession, useSubmit } from "./ui/form";
import { getCurrencyPickerOptions } from "../constants/currencies";
import { getLiabilityTypeIcon } from "../constants/typeIcons";
import { isUnpaidExpenseType } from "../constants/defaultTypes";
import { Account, Category, Entity, Liability, LiabilityType } from "../types";
import { getCategoryIcon } from "../constants/categoryIcons";
import { formatAmount } from "../utils/currency";
import { toLocalISODate } from "../utils/date";
import { radius, spacing, useKTheme } from "../theme/theme";
import { buildLiability, loanCharge, validateLiability, type LiabilityDraft } from "./liabilityDraft";

export interface LiabilityFormValues {
	name: string;
	liability_type_id: number;
	currency: string;
	total_amount: number;
	current_balance: number;
	/** null clears existing notes. */
	notes: string | null;
	entity_id: number | null;
	/** New liability only: the account the loan cash went into, and how much arrived. */
	account_id?: number | null;
	cash_received?: number | null;
	/** Expense category for what's owed above the cash received. */
	charge_category_id?: number | null;
	/** New liability only: set when it's an expense that fell due unpaid. */
	unpaid_expense?: { categoryId: number; dueDate: string } | null;
}

interface LiabilityFormSheetProps {
	visible: boolean;
	onDismiss: () => void;
	liabilityTypes: LiabilityType[];
	entities: Entity[];
	/** Accounts the loan can be received into (new liabilities only). */
	accounts?: Account[];
	/** Expense categories for an unpaid expense, or a loan's charge (total to repay − cash received). */
	expenseCategories?: Category[];
	/** Present when editing. */
	liability?: Liability | null;
	/** Pre-selects who it's owed to for a new liability. */
	presetEntityId?: number;
	/** Persist the values; throw to keep the sheet open with the error shown. */
	onSubmit: (values: LiabilityFormValues) => Promise<void>;
}

const Body: React.FC<Omit<LiabilityFormSheetProps, "visible">> = ({
	onDismiss,
	liabilityTypes,
	entities,
	accounts = [],
	expenseCategories = [],
	liability,
	presetEntityId,
	onSubmit,
}) => {
	const theme = useKTheme();
	const editing = !!liability;
	const [name, setName] = useState(liability?.name ?? "");
	const [typeId, setTypeId] = useState<number | null>(
		liability?.liability_type_id ?? liabilityTypes[0]?.id ?? null
	);
	const unpaid = !editing && isUnpaidExpenseType(liabilityTypes.find((t) => t.id === typeId)?.name);
	const [currency, setCurrency] = useState<string | null>(liability?.currency ?? "RWF");
	const [total, setTotal] = useState(liability ? String(liability.total_amount) : "");
	const [balance, setBalance] = useState(liability ? String(liability.current_balance) : "");
	const [entityId, setEntityId] = useState<number | null>(liability?.entity_id ?? presetEntityId ?? null);
	const [notes, setNotes] = useState(liability?.notes ?? "");
	const [accountId, setAccountId] = useState<number | null>(null);
	const [cash, setCash] = useState("");
	const [chargeCategoryId, setChargeCategoryId] = useState<number | null>(null);
	const [expenseCategoryId, setExpenseCategoryId] = useState<number | null>(null);
	const [dueDate, setDueDate] = useState(toLocalISODate());
	const [errors, setErrors] = useState<Record<string, string>>({});

	const currentTypeName = liabilityTypes.find((t) => t.id === liability?.liability_type_id)?.name;
	const typeOptions = useMemo(
		() =>
			liabilityTypes
				// Retyping wouldn't add or remove the expense, so an existing liability stays the kind it is.
				.filter((t) => !liability || isUnpaidExpenseType(t.name) === isUnpaidExpenseType(currentTypeName))
				.map((t) => ({ value: t.id, label: t.name, icon: getLiabilityTypeIcon(t.name) })),
		[liabilityTypes, liability, currentTypeName]
	);
	const entityOptions = useMemo(
		() =>
			[...entities]
				.sort((a, b) => a.name.localeCompare(b.name))
				.map((e) => ({
					value: e.id,
					label: e.name,
					icon: e.is_individual ? ("account-outline" as const) : ("domain" as const),
				})),
		[entities]
	);
	const currencies = useMemo(getCurrencyPickerOptions, []);
	const accountOptions = useMemo(
		() =>
			accounts
				.filter((a) => a.currency === currency)
				.map((a) => ({
					value: a.id,
					label: a.name,
					trailing: formatAmount(a.current_balance, a.currency),
					icon: "wallet-outline" as const,
				})),
		[accounts, currency]
	);
	const interest = loanCharge({ accountId, total, cash });
	const categoryOptions = useMemo(
		() =>
			[...expenseCategories]
				.sort((a, b) => a.name.localeCompare(b.name))
				.map((c) => ({ value: c.id, label: c.name, icon: getCategoryIcon(c.name, "expense") })),
		[expenseCategories]
	);

	const changeType = (next: number | null) => {
		setTypeId(next);
		// The fields, and so their messages, depend on the type.
		setErrors({});
	};

	const changeCurrency = (next: string | null) => {
		setCurrency(next);
		// The loan account must be in the liability's currency.
		setAccountId(null);
	};

	const { submit, saving, error } = useSubmit(async () => {
		if (editing) {
			const e: Record<string, string> = {};
			if (!name.trim()) e.name = "Give the liability a name";
			if (!typeId) e.type = "Choose a type";
			setErrors(e);
			if (Object.keys(e).length) return;
			await onSubmit({
				name: name.trim(),
				liability_type_id: typeId!,
				// Amounts change through payments, never through edits.
				currency: liability!.currency,
				total_amount: liability!.total_amount,
				current_balance: liability!.current_balance,
				notes: notes.trim() || null,
				entity_id: entityId,
			});
			return;
		}
		const draft: LiabilityDraft = {
			name, typeId, unpaid, currency, total, balance, accountId, cash,
			chargeCategoryId, expenseCategoryId, dueDate, entityId, notes,
		};
		const e = validateLiability(draft, toLocalISODate());
		setErrors(e);
		if (Object.keys(e).length) return;
		await onSubmit(buildLiability(draft));
	});

	return (
		<>
			<TextField label="Name" value={name} onChangeText={setName} error={errors.name} autoCapitalize="words" placeholder={unpaid ? "e.g. November rent" : undefined} />
			<SelectField
				label="Type"
				value={typeId}
				options={typeOptions}
				onChange={changeType}
				error={errors.type}
				icon="shape-outline"
				helper={
					unpaid
						? "Something that was due and you haven't paid, like rent. It counts as spending on its due date. When you pay, use Pay back here instead of adding a new expense."
						: undefined
				}
			/>
			{editing ? (
				<View style={[styles.locked, { backgroundColor: theme.colors.surfaceVariant }]}>
					<Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
						{`Total to repay ${formatAmount(liability!.total_amount, liability!.currency)} · ${formatAmount(liability!.current_balance, liability!.currency)} still owed. Amounts change through payments, not edits.`}
					</Text>
				</View>
			) : (
				<>
					<SelectField
						label="Currency"
						value={currency}
						options={currencies}
						onChange={changeCurrency}
						error={errors.currency}
						icon="cash-multiple"
					/>
					<AmountField
						label={unpaid ? "Amount unpaid" : "Total to repay"}
						value={total}
						onChangeText={setTotal}
						currency={currency ?? "RWF"}
						error={errors.total}
						helper={unpaid ? "Only the part you still owe." : "Everything you owe, including interest and fees."}
					/>
					{unpaid ? (
						<>
							<SelectField
								label="Expense category"
								value={expenseCategoryId}
								options={categoryOptions}
								onChange={setExpenseCategoryId}
								icon="shape-outline"
								error={errors.expenseCategory}
								emptyMessage="No expense categories yet."
							/>
							<DateField label="Was due on" value={dueDate} onChange={setDueDate} error={errors.dueDate} />
						</>
					) : (
						<>
							<SelectField
								label="Received into account (optional)"
								value={accountId}
								options={accountOptions}
								onChange={setAccountId}
								icon="wallet-plus-outline"
								clearable
								helper={accountId ? undefined : "Pick the account the loan money went into, if any."}
								emptyMessage={`No ${currency ?? ""} accounts yet.`}
							/>
							{accountId ? (
								<>
									<AmountField
										label="Cash received"
										value={cash}
										onChangeText={setCash}
										currency={currency ?? "RWF"}
										error={errors.cash}
										helper={
											interest > 0
												? `The extra ${formatAmount(interest, currency ?? "RWF")} is recorded as a charge on this liability.`
												: "The amount that actually reached the account."
										}
									/>
									{interest > 0 ? (
										<SelectField
											label="Charge category"
											value={chargeCategoryId}
											options={categoryOptions}
											onChange={setChargeCategoryId}
											icon="shape-outline"
											error={errors.chargeCategory}
											helper="Interest, fees or anything else owed above the cash received."
											emptyMessage="No expense categories yet."
										/>
									) : null}
								</>
							) : (
								<AmountField
									label="Still owed"
									value={balance}
									onChangeText={setBalance}
									currency={currency ?? "RWF"}
									error={errors.balance}
									helper="Leave empty if you haven't repaid anything yet."
								/>
							)}
						</>
					)}
				</>
			)}
			<SelectField
				label="Owed to (optional)"
				value={entityId}
				options={entityOptions}
				onChange={setEntityId}
				icon="account-outline"
				clearable
				emptyMessage="No people or organisations yet. Add them under More › Entities."
			/>
			<TextField label="Notes (optional)" value={notes} onChangeText={setNotes} multiline />
			<FormActions
				onCancel={onDismiss}
				onSubmit={submit}
				saving={saving}
				error={error}
				submitLabel={editing ? "Save changes" : "Add liability"}
			/>
		</>
	);
};

const LiabilityFormSheet: React.FC<LiabilityFormSheetProps> = (props) => {
	const session = useSheetSession(props.visible);
	return (
		<Sheet
			visible={props.visible}
			onDismiss={props.onDismiss}
			title={props.liability ? "Edit liability" : "New liability"}
		>
			<Body key={session} {...props} />
		</Sheet>
	);
};

const styles = StyleSheet.create({
	locked: {
		padding: spacing.md,
		borderRadius: radius.md,
		marginBottom: spacing.md,
	},
});

export default LiabilityFormSheet;
