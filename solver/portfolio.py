from ortools.sat.python import cp_model
def portfolio(data):
    rows=data["portfolio"]
    if not 1 <= len(rows) <= 256:
        raise ValueError("Invalid portfolio")
    model=cp_model.CpModel()
    pick=[model.new_bool_var(str(i)) for i in range(len(rows))]
    model.add(sum(pick)==min(len(rows),data["limit"]))
    model.add(pick[0]==1)
    groups={}
    for i,(_,features) in enumerate(rows):
        for feature in set(features):
            groups.setdefault(feature,[]).append(pick[i])
    coverage=[]
    for feature,members in groups.items():
        present=model.new_bool_var("covered")
        model.add_max_equality(present,members)
        coverage.append((5 if feature.startswith(("orientation:","function:")) else 1)*present)
    model.maximize(sum(round(score*1000)*v for (score,_),v in zip(rows,pick))+2500*sum(coverage))
    solver=cp_model.CpSolver()
    solver.parameters.num_search_workers=1
    solver.parameters.max_time_in_seconds=5
    status=solver.solve(model)
    if status not in (cp_model.OPTIMAL,cp_model.FEASIBLE):
        raise ValueError("No feasible portfolio")
    return dict(indices=[i for i,v in enumerate(pick) if solver.value(v)],status=solver.status_name(status))

